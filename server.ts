import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";
import session from "express-session";
import bcrypt from "bcryptjs";
import { TOTP } from "otplib";

const authenticator = new TOTP();
import QRCode from "qrcode";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = process.env.DB_PATH || "camax.db";
const db = new Database(dbPath);

// Initialize Database Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    role TEXT CHECK(role IN ('client', 'photographer')) NOT NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    phone_number TEXT,
    is_verified INTEGER DEFAULT 0,
    fcm_token TEXT,
    totp_secret TEXT,
    is_2fa_enabled INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS photographer_profiles (
    id TEXT PRIMARY KEY REFERENCES users(id),
    bio TEXT,
    styles TEXT, -- JSON array
    experience_years INTEGER DEFAULT 0,
    city TEXT,
    state TEXT,
    country TEXT DEFAULT 'India',
    address TEXT,
    min_budget_inr INTEGER DEFAULT 0,
    profile_image_url TEXT,
    avg_rating REAL DEFAULT 0.0,
    total_reviews INTEGER DEFAULT 0,
    total_views INTEGER DEFAULT 0,
    is_published INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS photographer_packages (
    id TEXT PRIMARY KEY,
    photographer_id TEXT REFERENCES photographer_profiles(id),
    title TEXT NOT NULL,
    description TEXT,
    price_inr INTEGER NOT NULL,
    deliverables TEXT,
    is_active INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS portfolio_images (
    id TEXT PRIMARY KEY,
    photographer_id TEXT REFERENCES photographer_profiles(id),
    s3_key_original TEXT NOT NULL,
    s3_key_thumbnail TEXT NOT NULL,
    category TEXT,
    caption TEXT,
    is_featured INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS inquiries (
    id TEXT PRIMARY KEY,
    client_id TEXT REFERENCES users(id),
    photographer_id TEXT REFERENCES photographer_profiles(id),
    package_id TEXT REFERENCES photographer_packages(id),
    preferred_date DATE NOT NULL,
    message TEXT NOT NULL,
    status TEXT CHECK(status IN ('pending', 'accepted', 'declined')) DEFAULT 'pending',
    photographer_response TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    client_id TEXT REFERENCES users(id),
    photographer_id TEXT REFERENCES photographer_profiles(id),
    inquiry_id TEXT REFERENCES inquiries(id) UNIQUE,
    rating INTEGER CHECK(rating BETWEEN 1 AND 5) NOT NULL,
    review_text TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS favorites (
    id TEXT PRIMARY KEY,
    client_id TEXT REFERENCES users(id),
    photographer_id TEXT REFERENCES photographer_profiles(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(client_id, photographer_id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    photographer_id TEXT REFERENCES photographer_profiles(id),
    image_url TEXT NOT NULL,
    caption TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    post_id TEXT REFERENCES posts(id),
    user_id TEXT REFERENCES users(id),
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS post_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT REFERENCES posts(id),
    user_id TEXT REFERENCES users(id),
    comment_text TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    participant1_id TEXT REFERENCES users(id),
    participant2_id TEXT REFERENCES users(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(participant1_id, participant2_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT REFERENCES conversations(id),
    sender_id TEXT REFERENCES users(id),
    text TEXT NOT NULL,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

try {
  db.exec(`ALTER TABLE users ADD COLUMN totp_secret TEXT;`);
} catch (e) {
  // Column might already exist
}

try {
  db.exec(`ALTER TABLE users ADD COLUMN is_2fa_enabled INTEGER DEFAULT 0;`);
} catch (e) {
  // Column might already exist
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  const wss = new WebSocketServer({ server });
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(session({
    secret: "camax-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: { 
      secure: true,
      sameSite: 'none',
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
  }));

  // Auth Routes
  app.post("/api/auth/signup", async (req, res) => {
    const { name, email, password, role } = req.body;
    const id = Math.random().toString(36).substring(7);
    const passwordHash = await bcrypt.hash(password, 10);
    
    try {
      db.prepare(`INSERT INTO users (id, role, name, email, password_hash) VALUES (?, ?, ?, ?, ?)`).run(
        id, role, name, email, passwordHash
      );
      
      if (role === 'photographer') {
        db.prepare(`INSERT INTO photographer_profiles (id, is_published) VALUES (?, 0)`).run(id);
      }
      
      const user = { id, name, email, role };
      // @ts-ignore
      req.session.user = user;
      res.json(user);
    } catch (e) {
      res.status(400).json({ error: "Email already exists" });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body;
    const user = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as any;
    
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    
    if (user.is_2fa_enabled) {
      // @ts-ignore
      req.session.pendingUserId = user.id;
      return res.json({ requires2FA: true });
    }

    const userData = { id: user.id, name: user.name, email: user.email, role: user.role };
    // @ts-ignore
    req.session.user = userData;
    res.json(userData);
  });

  app.post("/api/auth/login/2fa", async (req, res) => {
    // @ts-ignore
    const pendingUserId = req.session.pendingUserId;
    if (!pendingUserId) return res.status(401).json({ error: "Session expired or invalid" });

    const { token } = req.body;
    const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(pendingUserId) as any;

    if (!user || !user.totp_secret) return res.status(400).json({ error: "2FA not set up" });

    const isValid = await authenticator.verify(token, { secret: user.totp_secret });
    if (!isValid.valid) return res.status(401).json({ error: "Invalid authenticator code" });

    const userData = { id: user.id, name: user.name, email: user.email, role: user.role };
    // @ts-ignore
    req.session.user = userData;
    // @ts-ignore
    delete req.session.pendingUserId;
    res.json(userData);
  });

  app.get("/api/auth/me", (req, res) => {
    // @ts-ignore
    if (req.session.user) {
      // @ts-ignore
      res.json(req.session.user);
    } else {
      res.status(401).json({ error: "Not authenticated" });
    }
  });

  app.post("/api/auth/become-photographer", requireAuth, (req: any, res) => {
    const userId = req.session.user.id;
    try {
      db.prepare(`UPDATE users SET role = 'photographer' WHERE id = ?`).run(userId);
      db.prepare(`INSERT OR IGNORE INTO photographer_profiles (id, is_published) VALUES (?, 0)`).run(userId);
      
      const user = db.prepare(`SELECT id, name, email, role FROM users WHERE id = ?`).get(userId);
      req.session.user = user;
      res.json(user);
    } catch (e) {
      res.status(500).json({ error: "Failed to update role" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => {
      res.json({ message: "Logged out" });
    });
  });

  app.post("/api/auth/refresh", (req, res) => {
    // Stub for refresh token logic
    // @ts-ignore
    if (req.session.user) res.json(req.session.user);
    else res.status(401).json({ error: "Unauthorized" });
  });

  app.post("/api/auth/forgot-password", (req, res) => {
    res.json({ message: "Password reset email sent (stub)" });
  });

  // Role-based Middleware
  const requireAuth = (req: any, res: any, next: any) => {
    if (!req.session.user) return res.status(401).json({ error: "Authentication required" });
    next();
  };

  const requireRole = (role: string) => (req: any, res: any, next: any) => {
    if (!req.session.user) return res.status(401).json({ error: "Authentication required" });
    if (req.session.user.role !== role) return res.status(403).json({ error: "Forbidden" });
    next();
  };

  // 2FA Routes
  app.get("/api/auth/2fa/status", requireAuth, (req: any, res) => {
    const userId = req.session.user.id;
    const user = db.prepare(`SELECT is_2fa_enabled FROM users WHERE id = ?`).get(userId) as any;
    res.json({ is2FAEnabled: !!user.is_2fa_enabled });
  });

  app.post("/api/auth/2fa/setup", requireAuth, async (req: any, res) => {
    const userId = req.session.user.id;
    const user = db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId) as any;
    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.toURI({ label: user.email, issuer: 'Camax', secret });

    db.prepare(`UPDATE users SET totp_secret = ? WHERE id = ?`).run(secret, userId);

    const qrCodeImage = await QRCode.toDataURL(otpauthUrl);
    res.json({ qrCode: qrCodeImage, secret });
  });

  app.post("/api/auth/2fa/verify", requireAuth, async (req: any, res) => {
    const userId = req.session.user.id;
    const { token } = req.body;
    const user = db.prepare(`SELECT totp_secret FROM users WHERE id = ?`).get(userId) as any;

    if (!user.totp_secret) return res.status(400).json({ error: "2FA setup not initiated" });

    const isValid = await authenticator.verify(token, { secret: user.totp_secret });
    if (isValid.valid) {
      db.prepare(`UPDATE users SET is_2fa_enabled = 1 WHERE id = ?`).run(userId);
      res.json({ message: "2FA enabled successfully" });
    } else {
      res.status(400).json({ error: "Invalid code" });
    }
  });

  app.post("/api/auth/2fa/disable", requireAuth, (req: any, res) => {
    const userId = req.session.user.id;
    db.prepare(`UPDATE users SET is_2fa_enabled = 0, totp_secret = NULL WHERE id = ?`).run(userId);
    res.json({ message: "2FA disabled successfully" });
  });

  // 10.2 Photographer Discovery Endpoints
  app.post("/api/photographers/:id/view", (req, res) => {
    db.prepare(`UPDATE photographer_profiles SET total_views = total_views + 1 WHERE id = ?`).run(req.params.id);
    res.json({ message: "View count incremented" });
  });

  app.get("/api/photographers/:id/portfolio", (req, res) => {
    const portfolio = db.prepare(`SELECT * FROM portfolio_images WHERE photographer_id = ? ORDER BY sort_order ASC`).all(req.params.id);
    res.json(portfolio);
  });

  app.get("/api/photographers/:id/reviews", (req, res) => {
    const reviews = db.prepare(`
      SELECT r.*, u.name as client_name 
      FROM reviews r 
      JOIN users u ON r.client_id = u.id 
      WHERE r.photographer_id = ?
      ORDER BY r.created_at DESC
    `).all(req.params.id);
    res.json(reviews);
  });

  // 10.3 Photographer Management Endpoints
  app.get("/api/photographer/me", requireRole('photographer'), (req: any, res) => {
    const userId = req.session.user.id;
    const profile = db.prepare(`
      SELECT p.*, u.name, u.email, u.phone_number 
      FROM photographer_profiles p 
      JOIN users u ON p.id = u.id 
      WHERE p.id = ?
    `).get(userId);
    const packages = db.prepare(`SELECT * FROM photographer_packages WHERE photographer_id = ?`).all(userId);
    const portfolio = db.prepare(`SELECT * FROM portfolio_images WHERE photographer_id = ?`).all(userId);
    res.json({ ...profile, packages, portfolio });
  });

  app.put("/api/photographer/me", requireRole('photographer'), (req: any, res) => {
    const userId = req.session.user.id;
    const { bio, city, styles, min_budget_inr, profile_image_url, experience_years } = req.body;
    db.prepare(`
      UPDATE photographer_profiles 
      SET bio = ?, city = ?, styles = ?, min_budget_inr = ?, profile_image_url = ?, experience_years = ?
      WHERE id = ?
    `).run(bio, city, JSON.stringify(styles), min_budget_inr, profile_image_url, experience_years, userId);
    res.json({ message: "Profile updated" });
  });

  app.post("/api/photographer/me/packages", requireRole('photographer'), (req: any, res) => {
    const userId = req.session.user.id;
    const { title, description, price_inr, deliverables } = req.body;
    const id = Math.random().toString(36).substring(7);
    db.prepare(`
      INSERT INTO photographer_packages (id, photographer_id, title, description, price_inr, deliverables)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, userId, title, description, price_inr, deliverables);
    res.json({ id, message: "Package created" });
  });

  app.get("/api/photographer/me/inquiries", requireRole('photographer'), (req: any, res) => {
    const userId = req.session.user.id;
    const inquiries = db.prepare(`
      SELECT i.*, u.name as client_name, p.title as package_title
      FROM inquiries i
      JOIN users u ON i.client_id = u.id
      JOIN photographer_packages p ON i.package_id = p.id
      WHERE i.photographer_id = ?
      ORDER BY i.created_at DESC
    `).all(userId);
    res.json(inquiries);
  });

  app.put("/api/photographer/me/inquiries/:id", requireRole('photographer'), (req: any, res) => {
    const userId = req.session.user.id;
    const { status, photographer_response } = req.body;
    db.prepare(`
      UPDATE inquiries 
      SET status = ?, photographer_response = ?
      WHERE id = ? AND photographer_id = ?
    `).run(status, photographer_response, req.params.id, userId);
    res.json({ message: "Inquiry updated" });
  });

  app.get("/api/photographer/me/analytics", requireRole('photographer'), (req: any, res) => {
    const userId = req.session.user.id;
    const profile = db.prepare(`SELECT total_views, total_reviews, avg_rating FROM photographer_profiles WHERE id = ?`).get(userId);
    const inquiryCounts = db.prepare(`
      SELECT status, COUNT(*) as count 
      FROM inquiries 
      WHERE photographer_id = ? 
      GROUP BY status
    `).all(userId);
    
    res.json({
      profileViews: profile.total_views,
      totalReviews: profile.total_reviews,
      averageRating: profile.avg_rating,
      inquiries: inquiryCounts
    });
  });

  // 10.4 Client Endpoints
  app.post("/api/inquiries", requireRole('client'), (req: any, res) => {
    const userId = req.session.user.id;
    const { photographerId, packageId, preferredDate, message } = req.body;
    const id = Math.random().toString(36).substring(7);
    db.prepare(`
      INSERT INTO inquiries (id, client_id, photographer_id, package_id, preferred_date, message)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, userId, photographerId, packageId, preferredDate, message);
    res.json({ id, message: "Inquiry sent" });
  });

  app.get("/api/client/me/bookings", requireRole('client'), (req: any, res) => {
    const userId = req.session.user.id;
    const bookings = db.prepare(`
      SELECT i.*, u.name as photographer_name, p.title as package_title
      FROM inquiries i
      JOIN users u ON i.photographer_id = u.id
      JOIN photographer_packages p ON i.package_id = p.id
      WHERE i.client_id = ?
      ORDER BY i.created_at DESC
    `).all(userId);
    res.json(bookings);
  });

  app.post("/api/client/me/favorites", requireRole('client'), (req: any, res) => {
    const userId = req.session.user.id;
    const { photographerId } = req.body;
    const id = Math.random().toString(36).substring(7);
    try {
      db.prepare(`INSERT INTO favorites (id, client_id, photographer_id) VALUES (?, ?, ?)`).run(id, userId, photographerId);
      res.json({ message: "Added to favorites" });
    } catch (e) {
      res.status(400).json({ error: "Already in favorites" });
    }
  });

  app.get("/api/client/me/favorites", requireRole('client'), (req: any, res) => {
    const userId = req.session.user.id;
    const favorites = db.prepare(`
      SELECT f.*, u.name, pp.profile_image_url, pp.city
      FROM favorites f
      JOIN users u ON f.photographer_id = u.id
      JOIN photographer_profiles pp ON f.photographer_id = pp.id
      WHERE f.client_id = ?
    `).all(userId);
    res.json(favorites);
  });

  app.post("/api/reviews", requireRole('client'), (req: any, res) => {
    const userId = req.session.user.id;
    const { inquiryId, photographerId, rating, reviewText } = req.body;
    const id = Math.random().toString(36).substring(7);
    
    db.transaction(() => {
      db.prepare(`
        INSERT INTO reviews (id, client_id, photographer_id, inquiry_id, rating, review_text)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, userId, photographerId, inquiryId, rating, reviewText);

      // Update photographer stats
      const stats = db.prepare(`
        SELECT AVG(rating) as avg, COUNT(*) as count 
        FROM reviews 
        WHERE photographer_id = ?
      `).get(photographerId);
      
      db.prepare(`
        UPDATE photographer_profiles 
        SET avg_rating = ?, total_reviews = ? 
        WHERE id = ?
      `).run(stats.avg, stats.count, photographerId);
    })();

    res.json({ id, message: "Review submitted" });
  });

  // 10.5 Notifications Endpoints
  app.get("/api/notifications", requireAuth, (req: any, res) => {
    const userId = req.session.user.id;
    const notifications = db.prepare(`
      SELECT * FROM notifications 
      WHERE user_id = ? 
      ORDER BY created_at DESC 
      LIMIT 50
    `).all(userId);
    res.json(notifications);
  });

  app.put("/api/notifications/:id/read", requireAuth, (req: any, res) => {
    const userId = req.session.user.id;
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(req.params.id, userId);
    res.json({ message: "Notification marked as read" });
  });

  app.post("/api/notifications/token", requireAuth, (req: any, res) => {
    const userId = req.session.user.id;
    const { token } = req.body;
    db.prepare(`UPDATE users SET fcm_token = ? WHERE id = ?`).run(token, userId);
    res.json({ message: "FCM token updated" });
  });

  app.put("/api/notifications/settings", requireAuth, (req: any, res) => {
    // In a real app, we'd have a notification_settings table
    res.json({ message: "Notification settings updated" });
  });

  // WebSocket Logic
  const clients = new Map<string, WebSocket>();

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url || "", `http://${req.headers.host}`);
    const userId = url.searchParams.get("userId");

    if (userId) {
      clients.set(userId, ws);
      console.log(`User ${userId} connected`);
    }

    ws.on("message", (data) => {
      try {
        const payload = JSON.parse(data.toString());
        if (payload.type === "message") {
          const { conversationId, senderId, receiverId, text } = payload;
          const messageId = Math.random().toString(36).substring(7);
          
          // Save to DB
          db.prepare(`INSERT INTO messages (id, conversation_id, sender_id, text) VALUES (?, ?, ?, ?)`).run(
            messageId, conversationId, senderId, text
          );

          const messageData = {
            type: "message",
            id: messageId,
            conversationId,
            senderId,
            text,
            created_at: new Date().toISOString()
          };

          // Send to receiver if online
          const receiverWs = clients.get(receiverId);
          if (receiverWs && receiverWs.readyState === WebSocket.OPEN) {
            receiverWs.send(JSON.stringify(messageData));
          }
          
          // Send back to sender for confirmation
          ws.send(JSON.stringify({ ...messageData, status: "sent" }));
        }
      } catch (e) {
        console.error("WS Message Error:", e);
      }
    });

    ws.on("close", () => {
      if (userId) {
        clients.delete(userId);
        console.log(`User ${userId} disconnected`);
      }
    });
  });

  // API Routes
  app.get("/api/chats", (req, res) => {
    const userId = req.query.userId as string;
    if (!userId) return res.status(400).json({ error: "userId required" });

    const chats = db.prepare(`
      SELECT 
        c.*, 
        u.name as other_user_name,
        pp.profile_image_url as other_user_avatar,
        (SELECT text FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
        (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_time,
        (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id AND sender_id != ? AND is_read = 0) as unread_count
      FROM conversations c
      JOIN users u ON (c.participant1_id = u.id OR c.participant2_id = u.id) AND u.id != ?
      LEFT JOIN photographer_profiles pp ON u.id = pp.id
      WHERE c.participant1_id = ? OR c.participant2_id = ?
      ORDER BY last_message_time DESC
    `).all(userId, userId, userId, userId);

    res.json(chats);
  });

  app.get("/api/chats/:id/messages", (req, res) => {
    const messages = db.prepare(`
      SELECT * FROM messages 
      WHERE conversation_id = ? 
      ORDER BY created_at ASC
    `).all(req.params.id);
    
    // Mark as read
    const userId = req.query.userId as string;
    if (userId) {
      db.prepare(`UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND sender_id != ?`).run(req.params.id, userId);
    }

    res.json(messages);
  });

  app.post("/api/chats", (req, res) => {
    const { participant1_id, participant2_id } = req.body;
    const id = Math.random().toString(36).substring(7);
    try {
      db.prepare(`INSERT INTO conversations (id, participant1_id, participant2_id) VALUES (?, ?, ?)`).run(id, participant1_id, participant2_id);
      res.json({ id });
    } catch (e) {
      // If already exists, find it
      const existing = db.prepare(`
        SELECT id FROM conversations 
        WHERE (participant1_id = ? AND participant2_id = ?) 
           OR (participant1_id = ? AND participant2_id = ?)
      `).get(participant1_id, participant2_id, participant2_id, participant1_id);
      res.json(existing);
    }
  });

  app.get("/api/posts", (req, res) => {
    const posts = db.prepare(`
      SELECT 
        p.*, 
        u.name as photographer_name, 
        u.id as photographer_user_id,
        pp.profile_image_url as photographer_avatar,
        pp.city as photographer_city,
        (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) as likes_count,
        (SELECT COUNT(*) FROM post_comments WHERE post_id = p.id) as comments_count
      FROM posts p
      JOIN users u ON p.photographer_id = u.id
      JOIN photographer_profiles pp ON p.photographer_id = pp.id
      ORDER BY p.created_at DESC
    `).all();

    // For each post, get comments
    const postsWithComments = posts.map((post: any) => {
      const comments = db.prepare(`
        SELECT c.*, u.name as user_name
        FROM post_comments c
        JOIN users u ON c.user_id = u.id
        WHERE c.post_id = ?
        ORDER BY c.created_at ASC
      `).all(post.id);
      return { ...post, comments };
    });

    res.json(postsWithComments);
  });

  app.post("/api/posts", (req, res) => {
    const { photographer_id, image_url, caption } = req.body;
    const id = Math.random().toString(36).substring(7);
    db.prepare(`INSERT INTO posts (id, photographer_id, image_url, caption) VALUES (?, ?, ?, ?)`).run(id, photographer_id, image_url, caption);
    res.json({ id, message: "Post created" });
  });

  app.post("/api/posts/:id/like", (req, res) => {
    const { user_id } = req.body;
    const post_id = req.params.id;
    try {
      db.prepare(`INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)`).run(post_id, user_id);
      res.json({ message: "Liked" });
    } catch (e) {
      db.prepare(`DELETE FROM post_likes WHERE post_id = ? AND user_id = ?`).run(post_id, user_id);
      res.json({ message: "Unliked" });
    }
  });

  app.post("/api/posts/:id/comment", (req, res) => {
    const { user_id, comment_text } = req.body;
    const post_id = req.params.id;
    const id = Math.random().toString(36).substring(7);
    db.prepare(`INSERT INTO post_comments (id, post_id, user_id, comment_text) VALUES (?, ?, ?, ?)`).run(id, post_id, user_id, comment_text);
    res.json({ id, message: "Comment added" });
  });

  app.get("/api/photographers", (req, res) => {
    const { style, city, minBudget, maxBudget, minRating, minReviews } = req.query;
    let query = `
      SELECT p.*, u.name, u.is_verified 
      FROM photographer_profiles p 
      JOIN users u ON p.id = u.id 
      WHERE p.is_published = 1
    `;
    const params: any[] = [];

    if (city) {
      query += ` AND p.city = ?`;
      params.push(city);
    }
    if (minBudget) {
      query += ` AND p.min_budget_inr >= ?`;
      params.push(Number(minBudget));
    }
    if (maxBudget) {
      query += ` AND p.min_budget_inr <= ?`;
      params.push(Number(maxBudget));
    }
    if (minRating) {
      query += ` AND p.avg_rating >= ?`;
      params.push(Number(minRating));
    }
    if (minReviews) {
      query += ` AND p.total_reviews >= ?`;
      params.push(Number(minReviews));
    }
    if (style) {
      query += ` AND p.styles LIKE ?`;
      params.push(`%${style}%`);
    }

    const photographers = db.prepare(query).all(...params);
    res.json(photographers);
  });

  app.post("/api/photographers/:id/verify", (req, res) => {
    const { is_verified } = req.body;
    db.prepare(`UPDATE users SET is_verified = ? WHERE id = ?`).run(is_verified ? 1 : 0, req.params.id);
    res.json({ message: "Verification status updated" });
  });

  app.get("/api/photographers/:id", (req, res) => {
    const photographer = db.prepare(`
      SELECT p.*, u.name, u.email, u.is_verified 
      FROM photographer_profiles p 
      JOIN users u ON p.id = u.id 
      WHERE p.id = ?
    `).get(req.params.id);

    if (!photographer) return res.status(404).json({ error: "Not found" });

    const packages = db.prepare(`SELECT * FROM photographer_packages WHERE photographer_id = ?`).all(req.params.id);
    const portfolio = db.prepare(`SELECT * FROM portfolio_images WHERE photographer_id = ?`).all(req.params.id);
    const reviews = db.prepare(`
      SELECT r.*, u.name as client_name 
      FROM reviews r 
      JOIN users u ON r.client_id = u.id 
      WHERE r.photographer_id = ?
    `).all(req.params.id);

    res.json({ ...photographer, packages, portfolio, reviews });
  });

  // Generic Error Handler
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error(err.stack);
    res.status(500).json({ error: "Internal Server Error", message: err.message });
  });

  // Mock data seed endpoint
  app.post("/api/seed", async (req, res) => {
    const names = [
      'Arjun Sharma', 'Priya Patel', 'Rahul Verma', 'Ananya Iyer', 'Vikram Singh',
      'Sanya Malhotra', 'Rohan Gupta', 'Ishani Das', 'Karan Johar', 'Meera Reddy',
      'Aditya Roy', 'Zoya Akhtar', 'Kabir Khan', 'Sia Kapoor', 'Aryan Khan',
      'Tara Sutaria', 'Varun Dhawan', 'Alia Bhatt', 'Ranbir Kapoor', 'Deepika Padukone',
      'Ranveer Singh', 'Priyanka Chopra', 'Nick Jonas', 'Shah Rukh Khan'
    ];
    const cities = ['Mumbai', 'Delhi', 'Bangalore', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata', 'Jaipur'];
    const styles = ['Wedding', 'Portrait', 'Corporate', 'Event', 'Fashion', 'Nature'];

    const passwordHash = await bcrypt.hash("password123", 10);
    const insertUser = db.prepare(`INSERT OR IGNORE INTO users (id, role, name, email, password_hash, is_verified) VALUES (?, ?, ?, ?, ?, ?)`);
    const insertProfile = db.prepare(`INSERT OR IGNORE INTO photographer_profiles (id, city, styles, min_budget_inr, profile_image_url, is_published, avg_rating, total_reviews) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`);
    const insertPackage = db.prepare(`INSERT OR IGNORE INTO photographer_packages (id, photographer_id, title, price_inr, description) VALUES (?, ?, ?, ?, ?)`);
    const insertPost = db.prepare(`INSERT OR IGNORE INTO posts (id, photographer_id, image_url, caption) VALUES (?, ?, ?, ?)`);

    names.forEach((name, i) => {
      const id = `p${i + 1}`;
      const city = cities[i % cities.length];
      const style = styles[i % styles.length];
      const budget = 10000 + (Math.floor(Math.random() * 10) * 5000);
      const rating = (4 + Math.random()).toFixed(1);
      const reviews = Math.floor(Math.random() * 150);
      const isVerified = Math.random() > 0.5 ? 1 : 0;
      const img = `https://picsum.photos/seed/camax_${id}/400/400`;

      insertUser.run(id, 'photographer', name, `${id}@example.com`, passwordHash, isVerified);
      insertProfile.run(id, city, JSON.stringify([style]), budget, img, rating, reviews);
      insertPackage.run(`pkg_${id}`, id, 'Standard Session', budget, 'High quality photoshoot with professional editing.');
      
      // Seed portfolio images
      const insertPortfolio = db.prepare(`INSERT OR IGNORE INTO portfolio_images (id, photographer_id, s3_key_original, s3_key_thumbnail, category) VALUES (?, ?, ?, ?, ?)`);
      for (let k = 1; k <= 4; k++) {
        insertPortfolio.run(`img_${id}_${k}`, id, `https://picsum.photos/seed/port_${id}_${k}/1200/800`, `https://picsum.photos/seed/port_${id}_${k}/400/300`, style);
      }

      // Seed 2 posts for each photographer
      for (let j = 1; j <= 2; j++) {
        const postId = `post_${id}_${j}`;
        insertPost.run(
          postId, 
          id, 
          `https://picsum.photos/seed/${postId}/800/800`, 
          `Capturing the essence of ${style} in ${city}. #photography #camax #${style.toLowerCase()}`
        );
      }
    });

    // Seed a guest client
    insertUser.run('guest_user', 'client', 'Guest User', 'guest@example.com', passwordHash, 1);

    res.json({ message: "Seeded 24 photographers and 48 posts. All passwords are 'password123'" });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
