/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Home, 
  Search, 
  Calendar, 
  Heart, 
  User, 
  ChevronRight, 
  Star, 
  MapPin, 
  Filter,
  Camera,
  ArrowLeft,
  MessageSquare,
  CheckCircle2,
  PlusSquare,
  MoreHorizontal,
  Send,
  Share2,
  Bookmark,
  MessageCircle,
  X
} from 'lucide-react';

// --- Types ---
interface Post {
  id: string;
  photographer_id: string;
  photographer_name: string;
  photographer_avatar: string;
  photographer_city: string;
  image_url: string;
  caption: string;
  likes_count: number;
  comments_count: number;
  created_at: string;
  comments: Array<{
    id: string;
    user_name: string;
    comment_text: string;
  }>;
}

interface Photographer {
  id: string;
  name: string;
  city: string;
  styles: string; // JSON string from DB
  min_budget_inr: number;
  profile_image_url: string;
  is_verified: number;
  avg_rating: number;
  total_reviews: number;
}

interface Chat {
  id: string;
  other_user_name: string;
  other_user_avatar: string;
  last_message: string;
  last_message_time: string;
  unread_count: number;
  participant1_id: string;
  participant2_id: string;
}

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  text: string;
  created_at: string;
}

// --- Utils ---
const safeFetch = async (url: string, options?: RequestInit) => {
  try {
    const res = await fetch(url, options);
    if (!res.ok) {
      const text = await res.text();
      // Don't log 401 as an error, it's handled by the app logic
      if (res.status !== 401) {
        console.error(`Fetch error: ${res.status} ${res.statusText}`, text);
      }
      try {
        return JSON.parse(text);
      } catch {
        return { error: text || res.statusText, status: res.status };
      }
    }
    const contentType = res.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      return await res.json();
    }
    return await res.text();
  } catch (err) {
    console.error(`Fetch exception for ${url}:`, err);
    return null;
  }
};

// --- Components ---

const BottomNav = ({ activeTab, setActiveTab, userRole }: { activeTab: string, setActiveTab: (t: string) => void, userRole?: string }) => {
  const tabs = [
    { id: 'home', icon: Home, label: 'Home' },
    { id: 'search', icon: Search, label: 'Search' },
    ...(userRole === 'client' ? [{ id: 'bookings', icon: Calendar, label: 'Bookings' }] : []),
    { id: 'feed', icon: PlusSquare, label: 'Feed' },
    { id: 'messages', icon: MessageCircle, label: 'Chat' },
    { id: 'profile', icon: User, label: 'Profile' },
  ];

  return (
    <nav className="bottom-nav">
      {tabs.map((item) => (
        <button
          key={item.id}
          onClick={() => setActiveTab(item.id)}
          className={`flex flex-col items-center gap-1 transition-colors ${
            activeTab === item.id ? 'text-vibrant-teal' : 'text-gray-400'
          }`}
        >
          <item.icon size={20} />
          <span className="text-[10px] font-medium uppercase tracking-wider">{item.label}</span>
        </button>
      ))}
    </nav>
  );
};

interface PhotographerCardProps {
  photographer: Photographer;
  onClick: () => void;
  key?: React.Key;
}

const PhotographerCard = ({ photographer, onClick }: PhotographerCardProps) => {
  const styles = JSON.parse(photographer.styles || '[]');
  return (
    <motion.div 
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className="card mb-4 cursor-pointer"
    >
      <div className="relative h-48">
        <img 
          src={photographer.profile_image_url} 
          alt={photographer.name}
          className="w-full h-full object-cover"
          referrerPolicy="no-referrer"
        />
        <div className="absolute top-3 right-3 bg-white/90 backdrop-blur px-2 py-1 rounded-md flex items-center gap-1">
          <Star size={14} className="text-yellow-500 fill-yellow-500" />
          <span className="text-xs font-bold">{photographer.avg_rating}</span>
        </div>
      </div>
      <div className="p-4">
        <div className="flex justify-between items-start mb-1">
          <div className="flex items-center gap-2">
            <h3 className="text-lg">{photographer.name}</h3>
            {photographer.is_verified === 1 && (
              <CheckCircle2 size={16} className="text-vibrant-teal fill-vibrant-teal/10" />
            )}
          </div>
          <span className="text-vibrant-teal font-bold">₹{photographer.min_budget_inr.toLocaleString()}</span>
        </div>
        <div className="flex items-center gap-1 text-gray-500 text-sm mb-2">
          <MapPin size={14} />
          <span>{photographer.city}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {styles.map((style: string) => (
            <span key={style} className="bg-gray-100 text-gray-600 text-[10px] px-2 py-1 rounded-full uppercase font-semibold">
              {style}
            </span>
          ))}
        </div>
      </div>
    </motion.div>
  );
};

const FeedScreen = ({ user }: { user: any }) => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [showUpload, setShowUpload] = useState(false);
  const [newPost, setNewPost] = useState({ caption: '', imageUrl: '' });
  const [bookmarked, setBookmarked] = useState<Set<string>>(new Set());
  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());

  const fetchPosts = () => {
    safeFetch('/api/posts')
      .then(data => data && setPosts(data));
  };

  useEffect(() => {
    fetchPosts();
  }, []);

  const handleLike = (postId: string) => {
    fetch(`/api/posts/${postId}/like`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: user.id })
    }).then(() => fetchPosts());
  };

  const handleShare = async (post: Post) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Photo by ${post.photographer_name}`,
          text: post.caption,
          url: window.location.href,
        });
      } catch (err) {
        console.log('Error sharing:', err);
      }
    } else {
      alert('Share link copied to clipboard!');
    }
  };

  const toggleBookmark = (postId: string) => {
    const newBookmarks = new Set(bookmarked);
    if (newBookmarks.has(postId)) newBookmarks.delete(postId);
    else newBookmarks.add(postId);
    setBookmarked(newBookmarks);
  };

  const toggleComments = (postId: string) => {
    const newExpanded = new Set(expandedComments);
    if (newExpanded.has(postId)) newExpanded.delete(postId);
    else newExpanded.add(postId);
    setExpandedComments(newExpanded);
  };

  const handleUpload = () => {
    fetch('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        photographer_id: user.id,
        image_url: newPost.imageUrl || `https://picsum.photos/seed/${Math.random()}/800/800`,
        caption: newPost.caption
      })
    }).then(() => {
      setShowUpload(false);
      setNewPost({ caption: '', imageUrl: '' });
      fetchPosts();
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewPost({ ...newPost, imageUrl: reader.result as string });
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-white overflow-y-auto pb-20">
      <header className="sticky top-0 bg-white/80 backdrop-blur z-10 px-5 py-4 border-b border-gray-100 flex justify-between items-center">
        <h1 className="text-xl font-bold tracking-tight">Feed</h1>
        {user.role === 'photographer' && (
          <button 
            onClick={() => setShowUpload(true)}
            className="text-vibrant-teal"
          >
            <PlusSquare size={24} />
          </button>
        )}
      </header>

      {showUpload && (
        <div className="p-5 border-b border-gray-100 bg-gray-50">
          <h3 className="font-bold mb-4">New Post</h3>
          
          <div className="mb-4">
            {newPost.imageUrl ? (
              <div className="relative w-full h-48 rounded-xl overflow-hidden mb-4">
                <img src={newPost.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                <button 
                  onClick={() => setNewPost({ ...newPost, imageUrl: '' })}
                  className="absolute top-2 right-2 bg-black/50 text-white p-1 rounded-full"
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer hover:bg-gray-100 transition-colors">
                <div className="flex flex-col items-center justify-center pt-5 pb-6">
                  <Camera className="w-8 h-8 text-gray-400 mb-2" />
                  <p className="text-sm text-gray-500 font-semibold">Click to upload photo</p>
                </div>
                <input type="file" className="hidden" accept="image/*" onChange={handleFileChange} />
              </label>
            )}
          </div>

          <textarea 
            placeholder="Write a caption..." 
            className="input-field mb-4 h-24 resize-none"
            value={newPost.caption}
            onChange={e => setNewPost({...newPost, caption: e.target.value})}
          />
          <div className="flex gap-2">
            <button onClick={handleUpload} className="btn-primary flex-1" disabled={!newPost.imageUrl && !newPost.caption}>Post</button>
            <button onClick={() => {
              setShowUpload(false);
              setNewPost({ caption: '', imageUrl: '' });
            }} className="btn-secondary flex-1">Cancel</button>
          </div>
        </div>
      )}

      <div className="flex flex-col">
        {posts.map(post => (
          <div key={post.id} className="mb-8">
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-3">
                <img src={post.photographer_avatar} className="w-8 h-8 rounded-full object-cover" alt="" />
                <div className="flex flex-col">
                  <span className="font-bold text-sm leading-none">{post.photographer_name}</span>
                  <span className="text-[10px] text-gray-400 mt-1">{post.photographer_city}</span>
                </div>
              </div>
              <MoreHorizontal size={20} className="text-gray-400" />
            </div>
            
            <img 
              src={post.image_url} 
              className="w-full aspect-square object-cover" 
              alt="Post" 
              onDoubleClick={() => handleLike(post.id)}
            />

            <div className="px-4 py-3">
              <div className="flex justify-between items-center mb-2">
                <div className="flex items-center gap-4">
                  <button onClick={() => handleLike(post.id)}>
                    <Heart size={24} className={post.likes_count > 0 ? "text-red-500 fill-red-500" : "text-gray-700"} />
                  </button>
                  <button onClick={() => toggleComments(post.id)}>
                    <MessageSquare size={24} className="text-gray-700" />
                  </button>
                  <button onClick={() => handleShare(post)}><Send size={24} className="text-gray-700" /></button>
                </div>
                <button onClick={() => toggleBookmark(post.id)}>
                  <Bookmark size={24} className={bookmarked.has(post.id) ? "text-vibrant-teal fill-vibrant-teal" : "text-gray-700"} />
                </button>
              </div>

              <p className="font-bold text-sm mb-1">{post.likes_count} likes</p>
              <p className="text-sm">
                <span className="font-bold mr-2">{post.photographer_name}</span>
                {post.caption}
              </p>
              
              <div className="mt-2 space-y-1">
                {(expandedComments.has(post.id) ? post.comments : post.comments.slice(0, 2)).map(comment => (
                  <p key={comment.id} className="text-xs">
                    <span className="font-bold mr-2">{comment.user_name}</span>
                    {comment.comment_text}
                  </p>
                ))}
                {post.comments.length > 2 && !expandedComments.has(post.id) && (
                  <button 
                    onClick={() => toggleComments(post.id)}
                    className="text-gray-400 text-xs"
                  >
                    View all {post.comments.length} comments
                  </button>
                )}
                {expandedComments.has(post.id) && post.comments.length > 2 && (
                  <button 
                    onClick={() => toggleComments(post.id)}
                    className="text-gray-400 text-xs"
                  >
                    Hide comments
                  </button>
                )}
              </div>
              <p className="text-[10px] text-gray-400 uppercase mt-2">
                {new Date(post.created_at).toLocaleDateString()}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const SearchScreen = ({ onSelectPhotographer }: { onSelectPhotographer: (id: string) => void }) => {
  const [photographers, setPhotographers] = useState<Photographer[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState({
    city: '',
    style: 'All',
    minBudget: '',
    minRating: 0,
    minReviews: 0,
  });

  const fetchFiltered = () => {
    const params = new URLSearchParams();
    if (filters.city) params.append('city', filters.city);
    if (filters.style !== 'All') params.append('style', filters.style);
    if (filters.minBudget) params.append('minBudget', filters.minBudget);
    if (filters.minRating > 0) params.append('minRating', filters.minRating.toString());
    if (filters.minReviews > 0) params.append('minReviews', filters.minReviews.toString());
    if (searchQuery) params.append('search', searchQuery);

    safeFetch(`/api/photographers?${params.toString()}`)
      .then(data => {
        if (data && !data.error && Array.isArray(data)) {
          setPhotographers(data);
        } else {
          setPhotographers([]);
        }
      });
  };

  useEffect(() => {
    const timer = setTimeout(fetchFiltered, 300);
    return () => clearTimeout(timer);
  }, [filters, searchQuery]);

  return (
    <div className="flex-1 flex flex-col bg-white overflow-hidden">
      <header className="px-5 py-4 border-b border-gray-100 flex flex-col gap-4">
        <div className="flex justify-between items-center">
          <h1 className="text-xl font-bold">Explore</h1>
          <div className="flex items-center gap-3">
            {(filters.city !== '' || filters.style !== 'All' || filters.minBudget !== '' || filters.minRating > 0 || filters.minReviews > 0) && (
              <button 
                onClick={() => setFilters({ city: '', style: 'All', minBudget: '', minRating: 0, minReviews: 0 })}
                className="text-[10px] font-bold text-vibrant-teal uppercase tracking-wider bg-vibrant-teal/10 px-3 py-1.5 rounded-full"
              >
                Clear Filters
              </button>
            )}
            <button 
              onClick={() => setShowFilters(!showFilters)}
              className={`p-2 rounded-lg transition-colors ${showFilters ? 'bg-vibrant-teal text-white' : 'bg-gray-100 text-gray-500'}`}
            >
              <Filter size={20} />
            </button>
          </div>
        </div>
        <div className="relative">
          <input 
            type="text" 
            placeholder="Search by name, city, or style..." 
            className="input-field pl-10 py-2 text-sm"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
        </div>
      </header>

      <AnimatePresence>
        {showFilters && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-gray-50 border-b border-gray-100 overflow-hidden"
          >
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">City</label>
                  <input 
                    type="text" 
                    placeholder="e.g. Mumbai" 
                    className="input-field py-2 text-sm"
                    value={filters.city}
                    onChange={e => setFilters({...filters, city: e.target.value})}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Min Budget (₹)</label>
                  <input 
                    type="number" 
                    placeholder="0" 
                    className="input-field py-2 text-sm"
                    value={filters.minBudget}
                    onChange={e => setFilters({...filters, minBudget: e.target.value})}
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Min Rating</label>
                <div className="flex gap-2">
                  {[0, 3, 4, 4.5].map(r => (
                    <button 
                      key={r}
                      onClick={() => setFilters({...filters, minRating: r})}
                      className={`flex-1 py-2 rounded-lg text-xs font-bold border ${filters.minRating === r ? 'bg-vibrant-teal border-vibrant-teal text-white' : 'bg-white border-gray-200 text-gray-500'}`}
                    >
                      {r === 0 ? 'Any' : `${r}+ ★`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Min Reviews</label>
                <div className="flex gap-2">
                  {[0, 10, 50, 100].map(rev => (
                    <button 
                      key={rev}
                      onClick={() => setFilters({...filters, minReviews: rev})}
                      className={`flex-1 py-2 rounded-lg text-xs font-bold border ${filters.minReviews === rev ? 'bg-vibrant-teal border-vibrant-teal text-white' : 'bg-white border-gray-200 text-gray-500'}`}
                    >
                      {rev === 0 ? 'Any' : `${rev}+`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button 
                  onClick={() => setFilters({ city: '', style: 'All', minBudget: '', minRating: 0, minReviews: 0 })}
                  className="flex-1 py-2 text-xs font-bold text-gray-400 uppercase"
                >
                  Reset
                </button>
                <button 
                  onClick={() => setShowFilters(false)}
                  className="flex-1 py-2 bg-deep-navy text-white rounded-lg text-xs font-bold uppercase"
                >
                  Apply
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex gap-2 px-5 py-4 overflow-x-auto no-scrollbar border-b border-gray-50">
        {['All', 'Wedding', 'Portrait', 'Event', 'Fashion'].map(cat => (
          <button 
            key={cat} 
            onClick={() => setFilters({...filters, style: cat})}
            className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all ${filters.style === cat ? 'bg-vibrant-teal text-white shadow-md shadow-vibrant-teal/20' : 'bg-gray-100 text-gray-500'}`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-24">
        {photographers.length > 0 ? (
          photographers.map(p => (
            <PhotographerCard key={p.id} photographer={p} onClick={() => onSelectPhotographer(p.id)} />
          ))
        ) : (
          <div className="flex flex-col items-center justify-center mt-20 text-center">
            <Search size={48} className="text-gray-200 mb-4" />
            <h3 className="text-lg mb-2">No Results Found</h3>
            <p className="text-gray-400 text-sm">Try adjusting your filters to find more photographers.</p>
          </div>
        )}
      </div>
    </div>
  );
};

// --- Screens ---

const SplashScreen = ({ onFinish }: { onFinish: () => void }) => {
  useEffect(() => {
    const timer = setTimeout(onFinish, 2500);
    return () => clearTimeout(timer);
  }, [onFinish]);

  return (
    <div className="fixed inset-0 bg-deep-navy flex flex-col items-center justify-center z-[100]">
      <motion.div
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
        className="flex flex-col items-center"
      >
        <div className="w-24 h-24 bg-gradient-to-br from-purple-600 to-orange-500 rounded-[2rem] flex items-center justify-center mb-6 shadow-2xl">
          <Camera size={48} className="text-white" />
        </div>
        <h1 className="text-white text-4xl tracking-tighter mb-2">CAMAX</h1>
        <p className="text-vibrant-teal/80 font-medium tracking-widest text-xs uppercase">Discover. Book. Shoot.</p>
      </motion.div>
    </div>
  );
};

const Onboarding = ({ onFinish }: { onFinish: () => void }) => {
  const [step, setStep] = useState(0);
  const slides = [
    { title: "Discover Talent", desc: "Browse through thousands of professional photographers near you.", icon: Search },
    { title: "Seamless Booking", desc: "Book your favorite photographer with just a few taps.", icon: Calendar },
    { title: "Capture Memories", desc: "Get high-quality photos delivered directly to your dashboard.", icon: Camera },
  ];

  return (
    <div className="flex-1 flex flex-col p-8 bg-white">
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <motion.div
          key={step}
          initial={{ x: 50, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          className="mb-12"
        >
          <div className="w-32 h-32 bg-gradient-to-br from-purple-500/10 to-orange-400/10 rounded-3xl flex items-center justify-center mx-auto mb-8">
            {React.createElement(slides[step].icon, { size: 64, className: "text-purple-600" })}
          </div>
          <h2 className="text-3xl mb-4">{slides[step].title}</h2>
          <p className="text-gray-500 leading-relaxed">{slides[step].desc}</p>
        </motion.div>
      </div>
      <div className="flex gap-2 justify-center mb-12">
        {slides.map((_, i) => (
          <div key={i} className={`h-1.5 rounded-full transition-all ${step === i ? 'w-8 bg-vibrant-teal' : 'w-2 bg-gray-200'}`} />
        ))}
      </div>
      <button 
        onClick={() => step < 2 ? setStep(step + 1) : onFinish()}
        className="btn-primary w-full"
      >
        {step < 2 ? 'Next' : 'Get Started'}
      </button>
    </div>
  );
};

const ChatListScreen = ({ userId, onSelectChat }: { userId: string, onSelectChat: (chat: Chat) => void }) => {
  const [chats, setChats] = useState<Chat[]>([]);

  useEffect(() => {
    safeFetch(`/api/chats?userId=${userId}`)
      .then(data => data && setChats(data));
  }, [userId]);

  return (
    <div className="flex-1 flex flex-col bg-white overflow-y-auto pb-20">
      <header className="px-5 py-4 border-b border-gray-100">
        <h1 className="text-xl font-bold">Messages</h1>
      </header>
      <div className="flex flex-col">
        {chats.map(chat => (
          <button 
            key={chat.id} 
            onClick={() => onSelectChat(chat)}
            className="flex items-center gap-4 p-4 hover:bg-gray-50 transition-colors border-b border-gray-50"
          >
            <div className="relative">
              <img src={chat.other_user_avatar || `https://picsum.photos/seed/${chat.id}/100/100`} className="w-14 h-14 rounded-full object-cover" alt="" />
              {chat.unread_count > 0 && (
                <div className="absolute -top-1 -right-1 w-5 h-5 bg-vibrant-teal text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-white">
                  {chat.unread_count}
                </div>
              )}
            </div>
            <div className="flex-1 text-left">
              <div className="flex justify-between items-center mb-1">
                <h3 className="font-bold text-sm">{chat.other_user_name}</h3>
                <span className="text-[10px] text-gray-400">{new Date(chat.last_message_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <p className="text-xs text-gray-500 line-clamp-1">{chat.last_message}</p>
            </div>
          </button>
        ))}
        {chats.length === 0 && (
          <div className="flex flex-col items-center justify-center mt-20 text-center px-10">
            <MessageCircle size={48} className="text-gray-200 mb-4" />
            <h3 className="text-lg mb-2">No Messages Yet</h3>
            <p className="text-gray-400 text-sm">Start a conversation with a photographer to discuss your next shoot.</p>
          </div>
        )}
      </div>
    </div>
  );
};

const ChatDetailScreen = ({ chat, userId, onBack, ws }: { chat: Chat, userId: string, onBack: () => void, ws: WebSocket | null }) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const scrollRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    safeFetch(`/api/chats/${chat.id}/messages?userId=${userId}`)
      .then(data => data && setMessages(data));
  }, [chat.id, userId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    if (!ws) return;

    const handleMessage = (event: MessageEvent) => {
      const data = JSON.parse(event.data);
      if (data.type === 'message' && data.conversationId === chat.id) {
        setMessages(prev => [...prev, data]);
      }
    };

    ws.addEventListener('message', handleMessage);
    return () => ws.removeEventListener('message', handleMessage);
  }, [ws, chat.id]);

  const handleSend = () => {
    if (!inputText.trim() || !ws) return;

    const otherUserId = chat.participant1_id === userId ? chat.participant2_id : chat.participant1_id;
    
    const payload = {
      type: 'message',
      conversationId: chat.id,
      senderId: userId,
      receiverId: otherUserId,
      text: inputText
    };

    ws.send(JSON.stringify(payload));
    setInputText('');
  };

  return (
    <div className="flex-1 flex flex-col bg-white">
      <header className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
        <button onClick={onBack} className="p-1"><ArrowLeft size={20} /></button>
        <img src={chat.other_user_avatar || `https://picsum.photos/seed/${chat.id}/100/100`} className="w-8 h-8 rounded-full object-cover" alt="" />
        <h3 className="font-bold text-sm flex-1">{chat.other_user_name}</h3>
        <button className="p-1 text-gray-400"><MoreHorizontal size={20} /></button>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50">
        {messages.map(msg => (
          <div key={msg.id} className={`flex ${msg.sender_id === userId ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[75%] p-3 rounded-2xl text-sm ${
              msg.sender_id === userId 
                ? 'bg-vibrant-teal text-white rounded-tr-none' 
                : 'bg-white text-gray-800 rounded-tl-none shadow-sm'
            }`}>
              {msg.text}
              <div className={`text-[9px] mt-1 ${msg.sender_id === userId ? 'text-white/70 text-right' : 'text-gray-400'}`}>
                {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="p-4 border-t border-gray-100 bg-white flex gap-2 items-center">
        <button className="p-2 text-gray-400"><PlusSquare size={24} /></button>
        <input 
          type="text" 
          placeholder="Type a message..." 
          className="flex-1 bg-gray-100 rounded-full px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-vibrant-teal"
          value={inputText}
          onChange={e => setInputText(e.target.value)}
          onKeyPress={e => e.key === 'Enter' && handleSend()}
        />
        <button 
          onClick={handleSend}
          className={`p-2 rounded-full transition-colors ${inputText.trim() ? 'bg-vibrant-teal text-white' : 'text-gray-300'}`}
        >
          <Send size={20} />
        </button>
      </div>
    </div>
  );
};

const LoginScreen = ({ onLogin, onSwitchToSignup }: { onLogin: (user: any) => void, onSwitchToSignup: () => void }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);
  const [totpToken, setTotpToken] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await safeFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    
    if (data && data.requires2FA) {
      setRequires2FA(true);
      setError('');
    } else if (data && !data.error) {
      onLogin(data);
    } else {
      setError(data?.error || 'Login failed');
    }
  };

  const handle2FALogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await safeFetch('/api/auth/login/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: totpToken })
    });
    
    if (data && !data.error) {
      onLogin(data);
    } else {
      setError(data?.error || 'Invalid 2FA code');
    }
  };

  if (requires2FA) {
    return (
      <div className="flex-1 flex flex-col p-8 bg-white justify-center">
        <div className="mb-12 text-center">
          <div className="w-20 h-20 bg-deep-navy rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-xl">
            <CheckCircle2 size={40} className="text-white" />
          </div>
          <h2 className="text-3xl font-bold mb-2">Two-Factor Auth</h2>
          <p className="text-gray-500">Enter the code from Google Authenticator</p>
        </div>

        <form onSubmit={handle2FALogin} className="space-y-4">
          {error && <p className="text-error-red text-xs font-bold text-center">{error}</p>}
          <div>
            <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Authentication Code</label>
            <input 
              type="text" 
              className="input-field text-center tracking-widest text-xl" 
              placeholder="000000"
              value={totpToken}
              onChange={e => setTotpToken(e.target.value)}
              required
              maxLength={6}
            />
          </div>
          <button type="submit" className="btn-primary w-full py-4 mt-4">Verify</button>
          <button 
            type="button" 
            onClick={() => setRequires2FA(false)} 
            className="w-full mt-4 py-4 text-gray-500 font-bold uppercase tracking-widest text-xs"
          >
            Back to Login
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col p-8 bg-white justify-center">
      <div className="mb-12 text-center">
        <div className="w-20 h-20 bg-deep-navy rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-xl">
          <Camera size={40} className="text-white" />
        </div>
        <h2 className="text-3xl font-bold mb-2">Welcome Back</h2>
        <p className="text-gray-500">Log in to your Camax account</p>
      </div>

      <form onSubmit={handleLogin} className="space-y-4">
        {error && <p className="text-error-red text-xs font-bold text-center">{error}</p>}
        <div>
          <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Email Address</label>
          <input 
            type="email" 
            className="input-field" 
            placeholder="name@example.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Password</label>
          <input 
            type="password" 
            className="input-field" 
            placeholder="••••••••"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
          />
        </div>
        <button type="submit" className="btn-primary w-full py-4 mt-4">Log In</button>
      </form>

      <p className="mt-8 text-center text-sm text-gray-500">
        Don't have an account? <button onClick={onSwitchToSignup} className="text-vibrant-teal font-bold">Sign Up</button>
      </p>
    </div>
  );
};

const SignupScreen = ({ onSignup, onSwitchToLogin }: { onSignup: (user: any) => void, onSwitchToLogin: () => void }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'client' | 'photographer'>('client');
  const [error, setError] = useState('');

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await safeFetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password, role })
    });
    if (data && !data.error) {
      onSignup(data);
    } else {
      setError(data?.error || 'Signup failed');
    }
  };

  return (
    <div className="flex-1 flex flex-col p-8 bg-white justify-center">
      <div className="mb-12 text-center">
        <h2 className="text-3xl font-bold mb-2">Create Account</h2>
        <p className="text-gray-500">Join the Camax community</p>
      </div>

      <div className="flex gap-2 mb-8 p-1 bg-gray-100 rounded-xl">
        <button 
          onClick={() => setRole('client')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${role === 'client' ? 'bg-white text-deep-navy shadow-sm' : 'text-gray-500'}`}
        >
          Client
        </button>
        <button 
          onClick={() => setRole('photographer')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${role === 'photographer' ? 'bg-white text-deep-navy shadow-sm' : 'text-gray-500'}`}
        >
          Photographer
        </button>
      </div>

      <form onSubmit={handleSignup} className="space-y-4">
        {error && <p className="text-error-red text-xs font-bold text-center">{error}</p>}
        <div>
          <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Full Name</label>
          <input 
            type="text" 
            className="input-field" 
            placeholder="John Doe"
            value={name}
            onChange={e => setName(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Email Address</label>
          <input 
            type="email" 
            className="input-field" 
            placeholder="name@example.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Password</label>
          <input 
            type="password" 
            className="input-field" 
            placeholder="••••••••"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
          />
        </div>
        <button type="submit" className="btn-primary w-full py-4 mt-4">Create Account</button>
      </form>

      <p className="mt-8 text-center text-sm text-gray-500">
        Already have an account? <button onClick={onSwitchToLogin} className="text-vibrant-teal font-bold">Log In</button>
      </p>
    </div>
  );
};

const HomeScreen = ({ onSelectPhotographer, setActiveTab }: { onSelectPhotographer: (id: string) => void, setActiveTab: (tab: string) => void }) => {
  const [photographers, setPhotographers] = useState<Photographer[]>([]);

  useEffect(() => {
    safeFetch('/api/photographers')
      .then(data => {
        if (data && !data.error && Array.isArray(data)) {
          setPhotographers(data);
        } else {
          setPhotographers([]);
        }
      });
  }, []);

  return (
    <div className="flex-1 overflow-y-auto pb-20 p-5">
      <header className="flex justify-between items-center mb-8 pt-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gradient-to-br from-purple-500 to-orange-400 rounded-xl flex items-center justify-center shadow-sm">
             <Camera size={20} className="text-white" />
          </div>
          <h1 className="text-lg font-bold text-deep-navy">Find a Photographer</h1>
        </div>
        <div className="w-10 h-10 rounded-full bg-gray-200 overflow-hidden">
          <img src="https://picsum.photos/seed/user/100/100" alt="Avatar" />
        </div>
      </header>

      <div className="relative mb-8" onClick={() => setActiveTab('search')}>
        <input 
          type="text" 
          placeholder="Search photographers, styles..." 
          className="input-field pl-12 cursor-pointer"
          readOnly
        />
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
      </div>

      <section className="mb-8">
        <div className="flex justify-between items-end mb-4">
          <h2 className="text-xl">Featured</h2>
          <button className="text-vibrant-teal text-sm font-bold">View All</button>
        </div>
        <div className="flex gap-4 overflow-x-auto pb-4 no-scrollbar">
          {photographers.map(p => (
            <div 
              key={p.id} 
              onClick={() => onSelectPhotographer(p.id)}
              className="min-w-[200px] card cursor-pointer"
            >
              <img src={p.profile_image_url} className="h-32 w-full object-cover" alt={p.name} />
              <div className="p-3">
                <h3 className="text-sm truncate">{p.name}</h3>
                <p className="text-xs text-gray-500">{p.city}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-xl mb-4">Popular Styles</h2>
        <div className="grid grid-cols-2 gap-4">
          {['Wedding', 'Portrait', 'Corporate', 'Event'].map(style => (
            <div key={style} className="relative h-24 rounded-xl overflow-hidden group cursor-pointer">
              <img 
                src={`https://picsum.photos/seed/${style}/400/200`} 
                className="absolute inset-0 w-full h-full object-cover transition-transform group-hover:scale-110" 
                alt={style}
              />
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                <span className="text-white font-bold uppercase tracking-widest text-xs">{style}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

const BookingsScreen = ({ user }: { user: any }) => {
  const [activeTab, setActiveTab] = useState<'Upcoming' | 'Past'>('Upcoming');
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    safeFetch('/api/client/me/bookings')
      .then(data => {
        if (data && !data.error && Array.isArray(data)) {
          setBookings(data);
        } else {
          setBookings([]);
        }
        setLoading(false);
      });
  }, []);

  // Mock data for demonstration if no real bookings exist
  const mockBookings = [
    {
      id: 'mock1',
      photographer_name: 'Arjun Sharma',
      package_title: 'Standard Session',
      preferred_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(), // 7 days from now
      status: 'accepted',
      created_at: new Date().toISOString(),
    },
    {
      id: 'mock2',
      photographer_name: 'Priya Patel',
      package_title: 'Premium Wedding',
      preferred_date: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(), // 30 days ago
      status: 'accepted',
      created_at: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: 'mock3',
      photographer_name: 'Rahul Verma',
      package_title: 'Corporate Headshots',
      preferred_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), // 14 days from now
      status: 'pending',
      created_at: new Date().toISOString(),
    }
  ];

  const displayBookings = bookings.length > 0 ? bookings : mockBookings;

  const filteredBookings = displayBookings.filter(b => {
    const isPast = new Date(b.preferred_date) < new Date();
    return activeTab === 'Upcoming' ? !isPast : isPast;
  });

  return (
    <div className="flex-1 p-5 overflow-y-auto pb-24">
      <h1 className="text-2xl font-bold mb-6">My Bookings</h1>
      <div className="flex border-b border-gray-100 mb-6">
        {['Upcoming', 'Past'].map(tab => (
          <button 
            key={tab} 
            onClick={() => setActiveTab(tab as 'Upcoming' | 'Past')}
            className={`flex-1 py-3 text-sm font-bold transition-colors ${activeTab === tab ? 'text-vibrant-teal border-b-2 border-vibrant-teal' : 'text-gray-400'}`}
          >
            {tab}
          </button>
        ))}
      </div>
      
      {loading ? (
        <div className="flex justify-center mt-10"><span className="text-gray-400">Loading...</span></div>
      ) : filteredBookings.length > 0 ? (
        <div className="space-y-4">
          {filteredBookings.map(booking => (
            <div key={booking.id} className="bg-white border border-gray-100 rounded-xl p-4 shadow-sm">
              <div className="flex justify-between items-start mb-2">
                <h3 className="font-bold text-lg">{booking.photographer_name}</h3>
                <span className={`text-xs px-2 py-1 rounded-full font-bold uppercase ${
                  booking.status === 'accepted' ? 'bg-green-100 text-green-700' :
                  booking.status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                  'bg-red-100 text-red-700'
                }`}>
                  {booking.status}
                </span>
              </div>
              <p className="text-sm text-gray-500 mb-1"><span className="font-semibold">Package:</span> {booking.package_title}</p>
              <p className="text-sm text-gray-500"><span className="font-semibold">Date:</span> {new Date(booking.preferred_date).toLocaleDateString()}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center mt-20 text-center">
          <Calendar size={48} className="text-gray-200 mb-4" />
          <h3 className="text-lg mb-2">No {activeTab} Bookings</h3>
          <p className="text-gray-400 text-sm">Your scheduled shoots will appear here.</p>
        </div>
      )}
    </div>
  );
};

const ProfileDetail = ({ id, onBack, user }: { id: string, onBack: () => void, user: any }) => {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    safeFetch(`/api/photographers/${id}`)
      .then(data => data && setData(data));
  }, [id]);

  if (!data) return <div className="flex-1 flex items-center justify-center">Loading...</div>;

  return (
    <div className="flex-1 overflow-y-auto pb-24">
      <div className="relative h-72">
        <img src={data.profile_image_url} className="w-full h-full object-cover" alt={data.name} />
        <button 
          onClick={onBack}
          className="absolute top-6 left-6 w-10 h-10 bg-white/90 backdrop-blur rounded-full flex items-center justify-center shadow-lg"
        >
          <ArrowLeft size={20} />
        </button>
        <button className="absolute top-6 right-6 w-10 h-10 bg-white/90 backdrop-blur rounded-full flex items-center justify-center shadow-lg">
          <Heart size={20} className="text-gray-400" />
        </button>
      </div>

      <div className="px-6 -mt-8 relative z-10">
        <div className="bg-white rounded-2xl shadow-xl p-6 mb-6">
          <div className="flex justify-between items-start mb-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h1 className="text-2xl font-bold">{data.name}</h1>
                {data.is_verified === 1 && (
                  <CheckCircle2 size={20} className="text-vibrant-teal fill-vibrant-teal/10" />
                )}
              </div>
              <div className="flex items-center gap-1 text-gray-500 text-sm">
                <MapPin size={14} />
                <span>{data.city}</span>
              </div>
            </div>
            <div className="bg-vibrant-teal/10 text-vibrant-teal px-3 py-1 rounded-full flex items-center gap-1">
              <Star size={14} className="fill-vibrant-teal" />
              <span className="font-bold">{data.avg_rating}</span>
            </div>
          </div>
          <p className="text-gray-600 text-sm leading-relaxed mb-4">{data.bio || "Professional photographer capturing life's most precious moments with style and precision."}</p>
          <div className="flex gap-2">
            {JSON.parse(data.styles || '[]').map((s: string) => (
              <span key={s} className="bg-gray-100 text-gray-600 text-[10px] px-2 py-1 rounded-full uppercase font-bold">{s}</span>
            ))}
          </div>
        </div>

        <section className="mb-8">
          <h2 className="text-xl mb-4">Packages</h2>
          {data.packages.map((pkg: any) => (
            <div key={pkg.id} className="card p-4 mb-4 border-l-4 border-l-vibrant-teal">
              <div className="flex justify-between items-center mb-2">
                <h3 className="font-bold">{pkg.title}</h3>
                <span className="text-vibrant-teal font-bold">₹{pkg.price_inr.toLocaleString()}</span>
              </div>
              <p className="text-sm text-gray-500 mb-3">{pkg.description}</p>
              <button className="btn-secondary w-full py-2 text-sm">Select Package</button>
            </div>
          ))}
        </section>

        <section className="mb-8">
          <h2 className="text-xl mb-4">Portfolio</h2>
          <div className="grid grid-cols-2 gap-2">
            {[1,2,3,4].map(i => (
              <img key={i} src={`https://picsum.photos/seed/port${i}/400/400`} className="rounded-lg aspect-square object-cover" alt="Portfolio" />
            ))}
          </div>
        </section>
      </div>

      <div className="fixed bottom-0 left-0 right-0 max-w-md mx-auto p-4 bg-white/80 backdrop-blur border-t border-gray-100 flex gap-4">
        <button className="flex-1 btn-primary">Request Booking</button>
        <button 
          onClick={() => {
            if (!data?.id) return;
            safeFetch('/api/chats', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ participant1_id: user.id, participant2_id: data.id })
            })
            .then(chat => {
              if (chat) {
                window.dispatchEvent(new CustomEvent('openChat', { detail: { ...chat, other_user_name: data.name, other_user_avatar: data.profile_image_url, participant1_id: user.id, participant2_id: data.id } }));
              }
            });
          }}
          className="w-14 h-14 bg-gray-100 rounded-lg flex items-center justify-center text-gray-600"
        >
          <MessageSquare size={24} />
        </button>
      </div>
    </div>
  );
};

// --- Main App ---

const ProfileScreen = ({ user, userRole, handleLogout }: { user: any, userRole: string, handleLogout: () => void }) => {
  const [is2FAEnabled, setIs2FAEnabled] = useState(false);
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [token, setToken] = useState('');
  const [setupMode, setSetupMode] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    safeFetch('/api/auth/2fa/status').then(data => {
      if (data && data.is2FAEnabled) setIs2FAEnabled(true);
    });
  }, []);

  const start2FASetup = async () => {
    const data = await safeFetch('/api/auth/2fa/setup', { method: 'POST' });
    if (data && data.qrCode) {
      setQrCode(data.qrCode);
      setSecret(data.secret);
      setSetupMode(true);
    }
  };

  const verify2FA = async () => {
    const data = await safeFetch('/api/auth/2fa/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    if (data && !data.error) {
      setIs2FAEnabled(true);
      setSetupMode(false);
      setToken('');
      setError('');
    } else {
      setError(data?.error || 'Invalid code');
    }
  };

  const disable2FA = async () => {
    await safeFetch('/api/auth/2fa/disable', { method: 'POST' });
    setIs2FAEnabled(false);
  };

  return (
    <div className="flex-1 p-5 overflow-y-auto pb-24">
      <div className="flex flex-col items-center mb-8">
        <div className="w-24 h-24 rounded-full bg-gray-200 mb-4 overflow-hidden border-4 border-white shadow-lg">
          <img src={userRole === 'photographer' ? `https://picsum.photos/seed/camax_${user.id}/200/200` : "https://picsum.photos/seed/user/200/200"} alt="Profile" />
        </div>
        <h2 className="text-xl mb-1">{user.name}</h2>
        <p className="text-gray-400 text-sm">{user.email}</p>
        <span className="mt-2 px-3 py-1 bg-vibrant-teal/10 text-vibrant-teal text-[10px] font-bold uppercase rounded-full">
          {userRole}
        </span>
      </div>

      <div className="space-y-2 mb-8">
        {[
          { label: 'Account Settings', icon: User },
          { label: 'Notifications', icon: MessageSquare },
          ...(userRole === 'client' ? [{ label: 'Become a Photographer', icon: Camera, highlight: true, onClick: async () => {
            const data = await safeFetch('/api/auth/become-photographer', { method: 'POST' });
            if (data && !data.error) {
              window.location.reload();
            }
          } }] : []),
          { label: 'Help & Support', icon: CheckCircle2 },
        ].map(item => (
          <button key={item.label} onClick={item.onClick} className="w-full flex items-center justify-between p-4 rounded-xl hover:bg-gray-50 transition-colors">
            <div className="flex items-center gap-4">
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${item.highlight ? 'bg-vibrant-teal/10 text-vibrant-teal' : 'bg-gray-100 text-gray-500'}`}>
                <item.icon size={20} />
              </div>
              <span className="font-semibold">{item.label}</span>
            </div>
            <ChevronRight size={18} className="text-gray-300" />
          </button>
        ))}
      </div>

      <div className="bg-white border border-gray-100 rounded-xl p-5 shadow-sm mb-8">
        <h3 className="font-bold text-lg mb-2">Security</h3>
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="font-semibold">Two-Factor Authentication</p>
            <p className="text-xs text-gray-500">Protect your account with Google Authenticator</p>
          </div>
          {is2FAEnabled ? (
            <span className="px-2 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-full">Enabled</span>
          ) : (
            <span className="px-2 py-1 bg-gray-100 text-gray-500 text-xs font-bold rounded-full">Disabled</span>
          )}
        </div>

        {setupMode ? (
          <div className="mt-4 border-t border-gray-100 pt-4 flex flex-col items-center">
            <p className="text-sm text-center mb-4">Scan this QR code with your Google Authenticator app.</p>
            <img src={qrCode} alt="QR Code" className="w-48 h-48 mb-4" />
            <p className="text-xs text-gray-400 mb-4 break-all text-center">Secret: {secret}</p>
            
            <input 
              type="text" 
              placeholder="Enter 6-digit code" 
              className="input-field text-center tracking-widest text-lg mb-2"
              value={token}
              onChange={e => setToken(e.target.value)}
              maxLength={6}
            />
            {error && <p className="text-error-red text-xs mb-2">{error}</p>}
            
            <div className="flex gap-2 w-full">
              <button onClick={() => setSetupMode(false)} className="flex-1 py-2 text-gray-500 font-bold text-sm">Cancel</button>
              <button onClick={verify2FA} className="flex-1 btn-primary py-2 text-sm">Verify</button>
            </div>
          </div>
        ) : is2FAEnabled ? (
          <button onClick={disable2FA} className="w-full py-3 border border-error-red text-error-red rounded-xl font-bold text-sm hover:bg-red-50 transition-colors">
            Disable 2FA
          </button>
        ) : (
          <button onClick={start2FASetup} className="w-full py-3 bg-deep-navy text-white rounded-xl font-bold text-sm hover:bg-opacity-90 transition-colors">
            Enable 2FA
          </button>
        )}
      </div>
      
      <button 
        onClick={handleLogout}
        className="w-full py-4 text-error-red font-bold uppercase tracking-widest text-xs"
      >
        Log Out
      </button>
    </div>
  );
};

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [activeTab, setActiveTab] = useState('home');
  const [selectedPhotographerId, setSelectedPhotographerId] = useState<string | null>(null);
  const [selectedChat, setSelectedChat] = useState<Chat | null>(null);
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [user, setUser] = useState<any>(null);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check session
    safeFetch('/api/auth/me')
      .then(data => {
        if (data && !data.error) {
          setUser(data);
        } else {
          // Seed mock data if no user (for demo purposes)
          fetch('/api/seed', { method: 'POST' });
        }
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!user) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}?userId=${user.id}`);
    
    socket.onopen = () => console.log('WS Connected');
    socket.onclose = () => console.log('WS Disconnected');
    
    setWs(socket);

    const handleOpenChat = (e: any) => {
      setSelectedPhotographerId(null);
      setSelectedChat(e.detail);
      setActiveTab('messages');
    };

    window.addEventListener('openChat', handleOpenChat);

    return () => {
      socket.close();
      window.removeEventListener('openChat', handleOpenChat);
    };
  }, [user]);

  const handleLogout = async () => {
    await safeFetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setWs(null);
    setSelectedChat(null);
    setSelectedPhotographerId(null);
  };

  if (showSplash) return <SplashScreen onFinish={() => {
    setShowSplash(false);
    setShowOnboarding(true);
  }} />;

  if (showOnboarding) return (
    <div className="mobile-container">
      <Onboarding onFinish={() => setShowOnboarding(false)} />
    </div>
  );

  if (loading) return <div className="flex-1 flex items-center justify-center bg-white">Loading...</div>;

  if (!user) {
    return (
      <div className="mobile-container">
        {authMode === 'login' 
          ? <LoginScreen onLogin={setUser} onSwitchToSignup={() => setAuthMode('signup')} />
          : <SignupScreen onSignup={setUser} onSwitchToLogin={() => setAuthMode('login')} />}
      </div>
    );
  }

  const currentUserId = user.id;
  const userRole = user.role;

  return (
    <div className="mobile-container">
      <AnimatePresence mode="wait">
        {selectedChat ? (
          <motion.div
            key="chat"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="absolute inset-0 bg-white z-[60] flex flex-col"
          >
            <ChatDetailScreen 
              chat={selectedChat} 
              userId={currentUserId} 
              onBack={() => setSelectedChat(null)} 
              ws={ws}
            />
          </motion.div>
        ) : selectedPhotographerId ? (
          <motion.div
            key="detail"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="absolute inset-0 bg-white z-50 flex flex-col"
          >
            <ProfileDetail 
              id={selectedPhotographerId} 
              onBack={() => setSelectedPhotographerId(null)} 
              user={user}
            />
          </motion.div>
        ) : (
          <motion.div
            key="main"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex-1 flex flex-col"
          >
            {activeTab === 'home' && <HomeScreen onSelectPhotographer={setSelectedPhotographerId} setActiveTab={setActiveTab} />}
            {activeTab === 'feed' && <FeedScreen user={user} />}
            {activeTab === 'search' && <SearchScreen onSelectPhotographer={setSelectedPhotographerId} />}
            {activeTab === 'messages' && <ChatListScreen userId={currentUserId} onSelectChat={setSelectedChat} />}
            {activeTab === 'bookings' && <BookingsScreen user={user} />}
            {activeTab === 'favorites' && (
              <div className="flex-1 p-5">
                <h1 className="text-2xl mb-6">Favorites</h1>
                <div className="flex flex-col items-center justify-center mt-20 text-center">
                  <Heart size={48} className="text-gray-200 mb-4" />
                  <h3 className="text-lg mb-2">Empty Wishlist</h3>
                  <p className="text-gray-400 text-sm">Save photographers you love to find them easily.</p>
                </div>
              </div>
            )}
            {activeTab === 'profile' && (
              <ProfileScreen user={user} userRole={userRole} handleLogout={handleLogout} />
            )}
            <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} userRole={userRole} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
