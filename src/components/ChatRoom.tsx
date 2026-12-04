import React, { useState, useEffect, useRef } from 'react';

// モジュールレベルのblobURLキャッシュ（再マウント時も即座に表示）
const _blobCache = new Map<string, string>();

// visibilitychange で visible に戻ったとき、無効化された blob URL を再 fetch させる仕組み
// Android WebView はバックグラウンド中に blob データをメモリ解放することがある
const _visibilitySubscribers = new Set<() => void>();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    _blobCache.forEach(url => URL.revokeObjectURL(url));
    _blobCache.clear();
    _visibilitySubscribers.forEach(fn => fn());
  }
});

// fetch()でHTTP画像を取得・キャッシュし mixed content を回避
// Capacitor 環境では CapacitorHttp インターセプターを使うために
// 相対パス変換した URL で fetch する
const ChatImage: React.FC<{src: string; alt: string; style?: React.CSSProperties; className?: string}> = ({ src, alt, style, className }) => {
  const [blobSrc, setBlobSrc] = useState<string>(() => _blobCache.get(src) || '');
  const [rev, setRev] = useState(0);
  const [failed, setFailed] = useState(false);

  // ページが visible に戻るたびに rev をインクリメントして再 fetch を起動
  useEffect(() => {
    const refresh = () => { setRev(r => r + 1); setFailed(false); };
    _visibilitySubscribers.add(refresh);
    return () => { _visibilitySubscribers.delete(refresh); };
  }, []);

  useEffect(() => {
    if (!src) return;
    // data: / blob: はそのまま表示
    if (src.startsWith('data:') || src.startsWith('blob:')) { setBlobSrc(src); return; }
    // キャッシュ済みなら即表示
    if (_blobCache.has(src)) { setBlobSrc(_blobCache.get(src)!); return; }
    let cancelled = false;
    setFailed(false);
    fetch(src).then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.blob();
    }).then(b => {
      if (cancelled) return;
      const url = URL.createObjectURL(b);
      _blobCache.set(src, url);
      setBlobSrc(url);
    }).catch(() => {
      // fetch 失敗: HTTP URLを<img src>に直接渡さない（Mixed Content ループ防止）
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [src, rev]);

  if (failed) {
    // 読み込み失敗時はプレースホルダーを表示
    return <div style={style} className={`${className} flex items-center justify-center bg-slate-200 text-slate-400 text-xs`}>画像</div>;
  }
  if (!blobSrc) return <div style={style} className={`${className} bg-slate-100 animate-pulse`} />;
  return <img src={blobSrc} alt={alt} style={style} className={className} />;
};

// 大きな画像をアップロード前にクライアント側で縮小する（WebViewのビットマップOOMクラッシュ防止）
// 長辺が maxDim を超える画像のみ JPEG に縮小。それ以外は元ファイルをそのまま返す。
async function downscaleImageIfNeeded(file: File, maxDim = 1600, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith('image')) return file;
  // GIF はアニメーション維持のため縮小しない
  if (file.type === 'image/gif') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    if (width <= maxDim && height <= maxDim) {
      bitmap.close?.();
      return file;
    }
    const scale = Math.min(maxDim / width, maxDim / height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) { bitmap.close?.(); return file; }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    canvas.width = 0;
    canvas.height = 0;
    return blob || file;
  } catch {
    return file;
  }
}

// テキスト内の URL を検出してリンク化する（タップでブラウザ起動）
const URL_REGEX = /(https?:\/\/[^\s]+)/g;
const URL_TEST = /^https?:\/\/[^\s]+$/;
function renderTextWithLinks(text: string): React.ReactNode {
  if (!text) return text;
  const parts = text.split(URL_REGEX);
  return parts.map((part, i) => {
    if (URL_TEST.test(part)) {
      // 末尾の句読点・閉じ括弧はリンクから除外
      const match = part.match(/^(.*?)([.,!?)）】」』]*)$/s);
      const url = match ? match[1] : part;
      const trailing = match ? match[2] : '';
      return (
        <React.Fragment key={i}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="underline text-blue-600 break-all"
          >
            {url}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}
import type { ChatRoom as ChatRoomType, Message, User, Sticker } from '../types';
import { ChatSettings, DEFAULT_CHAT_SETTINGS } from './SettingsTab';
import { apiUrl } from '../services/api';
import { STICKER_SETS } from '../data/stickers';
import { EMOJI_CATEGORIES } from '../data/emojis';
import {
  ChevronLeft,
  ChevronRight,
  Phone,
  Video as VideoIcon,
  Smile,
  Plus,
  Send,
  Image as ImageIcon,
  Camera,
  Film,
  Mic,
  Square,
  Play,
  Pause,
  Sparkles,
  Check,
  X,
  Volume2,
  Upload,
  Loader2,
  Maximize2,
  Menu,
  Search,
  Bell,
  BellOff,
  Images,
  FolderPlus,
  Copy,
  RotateCcw,
  Trash2,
  Scissors,
  ClipboardPaste,
  FileText,
  Download,
} from 'lucide-react';

interface ChatRoomProps {
  room: ChatRoomType;
  currentUser: User;
  messages: Message[];
  onSendMessage: (type: Message['type'], content: string, meta?: any) => void;
  onBack: () => void;
  onStartCall: (type: 'voice' | 'video') => void;
  isPartnerTyping?: boolean;
  onSendTypingStatus: (isTyping: boolean) => void;
  onDeleteMessage?: (messageId: string) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  replyingTo?: Message | null;
  onSetReplyingTo?: (msg: Message | null) => void;
  onLoadOlderMessages?: (roomId: string) => Promise<boolean>;
  chatSettings?: ChatSettings;
  onOpenAlbums?: () => void;
}

export const ChatRoom: React.FC<ChatRoomProps> = ({
  room,
  currentUser,
  messages,
  onSendMessage,
  onBack,
  onStartCall,
  isPartnerTyping = false,
  onSendTypingStatus,
  onDeleteMessage,
  onToggleReaction,
  replyingTo,
  onSetReplyingTo,
  onLoadOlderMessages,
  chatSettings = DEFAULT_CHAT_SETTINGS,
  onOpenAlbums,
}) => {
  const [inputText, setInputText] = useState('');
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [activeStickerTab, setActiveStickerTab] = useState(0);
  const [pickerMode, setPickerMode] = useState<'emoji' | 'sticker'>('emoji');
  const [activeEmojiCategory, setActiveEmojiCategory] = useState(0);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [isNotificationsOn, setIsNotificationsOn] = useState(true);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);

  // Message Reaction & Context Menu State
  const [selectedMsgForMenu, setSelectedMsgForMenu] = useState<Message | null>(null);
  const [textSelectMsg, setTextSelectMsg] = useState<Message | null>(null);
  const [mediaToDelete, setMediaToDelete] = useState<Message | null>(null);
  const [fileViewMsg, setFileViewMsg] = useState<Message | null>(null);
  // アプリ内クリップボード（買い付け用）
  const [internalClipboard, setInternalClipboard] = useState('');
  const [showPasteBar, setShowPasteBar] = useState(false);

  // 長押し検出用
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggered = useRef(false);

  // ファイルバブルのダブルタップ検出用
  const lastFileTapRef = useRef<{ id: string; time: number } | null>(null);

  // ページネーション（過去メッセージ読み込み）
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);

  // 未読へのジャンプ用: 開いた時点の最初の未読メッセージ
  const [showJumpButton, setShowJumpButton] = useState(false);

  // Fullscreen Media Lightbox State
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [dragStartX, setDragStartX] = useState<number | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileInputAllRef = useRef<HTMLInputElement>(null);
  const openImagePicker = () => { (window as any).__filePickerOpen = true; setTimeout(() => { (window as any).__filePickerOpen = false; }, 60000); fileInputRef.current?.click(); };
  const openFilePicker  = () => { (window as any).__filePickerOpen = true; setTimeout(() => { (window as any).__filePickerOpen = false; }, 60000); fileInputAllRef.current?.click(); };
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const isNearBottomRef = useRef<boolean>(true);

  const isAiRoom = room.id === 'room-ai' || room.members.some((m) => m.id === 'user-ai');

  // Filter image and video messages for the media viewer
  const mediaMessages = messages.filter((m) => m.type === 'image' || m.type === 'video');

  const openViewerForMessage = (messageId: string) => {
    const idx = mediaMessages.findIndex((m) => m.id === messageId);
    if (idx !== -1) {
      setViewerIndex(idx);
      setDragOffsetX(0);
    }
  };

  const closeViewer = () => {
    setViewerIndex(null);
    setDragOffsetX(0);
    setIsDragging(false);
  };

  const goToNextMedia = () => {
    if (viewerIndex !== null && viewerIndex < mediaMessages.length - 1) {
      setViewerIndex(viewerIndex + 1);
      setDragOffsetX(0);
    }
  };

  const goToPrevMedia = () => {
    if (viewerIndex !== null && viewerIndex > 0) {
      setViewerIndex(viewerIndex - 1);
      setDragOffsetX(0);
    }
  };

  // Drag / Swipe handlers for full screen lightbox
  const handleTouchStart = (e: React.TouchEvent | React.MouseEvent) => {
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    setDragStartX(clientX);
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent | React.MouseEvent) => {
    if (!isDragging || dragStartX === null) return;
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const diff = clientX - dragStartX;
    setDragOffsetX(diff);
  };

  const handleTouchEnd = () => {
    if (!isDragging) return;
    setIsDragging(false);
    const threshold = 60;
    if (dragOffsetX < -threshold) {
      goToNextMedia();
    } else if (dragOffsetX > threshold) {
      goToPrevMedia();
    } else {
      setDragOffsetX(0);
    }
    setDragStartX(null);
  };

  // Keyboard Navigation for Lightbox
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (viewerIndex === null) return;
      if (e.key === 'Escape') closeViewer();
      if (e.key === 'ArrowRight') goToNextMedia();
      if (e.key === 'ArrowLeft') goToPrevMedia();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerIndex, mediaMessages.length]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    (window as any).__filePickerOpen = false;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setIsUploadingFile(true);
    let remaining = files.length;

    files.forEach(async (file) => {
      const isVideo = file.type.startsWith('video');
      const uploadBlob = await downscaleImageIfNeeded(file);
      const formData = new FormData();
      formData.append('file', uploadBlob, file.name);
      formData.append('fileName', file.name);

      fetch(apiUrl('/api/upload'), { method: 'POST', body: formData })
        .then(async (res) => {
          if (res.ok) {
            const data = await res.json();
            onSendMessage(isVideo ? 'video' : 'image', apiUrl(data.url), { fileName: file.name, thumbUrl: data.thumbUrl ? apiUrl(data.thumbUrl) : undefined });
          } else {
            // フォールバック: dataUrl送信
            const reader = new FileReader();
            reader.onload = (evt) => {
              if (evt.target?.result) onSendMessage(isVideo ? 'video' : 'image', evt.target.result as string, { fileName: file.name });
            };
            reader.readAsDataURL(uploadBlob);
          }
        })
        .catch((uploadErr) => {
          console.error('Failed to upload file to server:', uploadErr);
          const reader = new FileReader();
          reader.onload = (evt) => {
            if (evt.target?.result) onSendMessage(isVideo ? 'video' : 'image', evt.target.result as string, { fileName: file.name });
          };
          reader.readAsDataURL(uploadBlob);
        })
        .finally(() => {
          remaining -= 1;
          if (remaining <= 0) {
            setIsUploadingFile(false);
            setShowPlusMenu(false);
          }
        });
    });

    e.target.value = '';
  };

  const handleFileAllUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    (window as any).__filePickerOpen = false;
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setIsUploadingFile(true);
    let remaining = files.length;
    files.forEach(async (file) => {
      const isVideo = file.type.startsWith('video');
      const isImage = file.type.startsWith('image');
      const uploadBlob = await downscaleImageIfNeeded(file);
      const formData = new FormData();
      formData.append('file', uploadBlob, file.name);
      formData.append('fileName', file.name);

      fetch(apiUrl('/api/upload'), { method: 'POST', body: formData })
        .then(async (res) => {
          if (res.ok) {
            const data = await res.json();
            const t = isVideo ? 'video' : isImage ? 'image' : 'file';
            onSendMessage(t, apiUrl(data.url), { fileName: file.name, thumbUrl: data.thumbUrl ? apiUrl(data.thumbUrl) : undefined });
          } else {
            const reader = new FileReader();
            reader.onload = (evt) => {
              if (evt.target?.result) onSendMessage('file', evt.target.result as string, { fileName: file.name });
            };
            reader.readAsDataURL(uploadBlob);
          }
        })
        .catch(() => {
          const reader = new FileReader();
          reader.onload = (evt) => {
            if (evt.target?.result) onSendMessage('file', evt.target.result as string, { fileName: file.name });
          };
          reader.readAsDataURL(uploadBlob);
        })
        .finally(() => {
          remaining -= 1;
          if (remaining <= 0) { setIsUploadingFile(false); setShowPlusMenu(false); }
        });
    });
    e.target.value = '';
  };

  // Auto scroll to bottom on new messages（下端付近にいる場合のみ）
  useEffect(() => {
    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setShowJumpButton(false);
    } else {
      // 下端にいない状態で新着 → ジャンプボタンを表示
      setShowJumpButton(true);
    }
  }, [messages, isPartnerTyping]);

  // ルーム切り替え時はページネーション状態をリセットし最下部へ
  useEffect(() => {
    setHasMoreOlder(true);
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView();
    });
  }, [room.id]);

  // スクロール監視: 上端で過去読み込み、下端判定でジャンプボタン制御
  const handleMessagesScroll = async () => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 120;
    if (isNearBottomRef.current) setShowJumpButton(false);

    // 上端付近に到達したら過去メッセージを読み込む
    if (el.scrollTop < 40 && hasMoreOlder && !isLoadingOlder && onLoadOlderMessages) {
      setIsLoadingOlder(true);
      prevScrollHeightRef.current = el.scrollHeight;
      const more = await onLoadOlderMessages(room.id);
      setHasMoreOlder(more);
      // 読み込み後にスクロール位置を維持
      requestAnimationFrame(() => {
        const container = scrollContainerRef.current;
        if (container) {
          container.scrollTop = container.scrollHeight - prevScrollHeightRef.current;
        }
        setIsLoadingOlder(false);
      });
    }
  };

  const scrollToBottom = () => {
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Voice recording timer
  useEffect(() => {
    if (isRecordingVoice) {
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
    }
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, [isRecordingVoice]);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    onSendTypingStatus(e.target.value.length > 0);
  };

  const handleSendText = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim()) return;

    onSendMessage('text', inputText.trim());
    setInputText('');
    onSendTypingStatus(false);
    setShowStickerPicker(false);
    setShowPlusMenu(false);
  };

  const handleSendSticker = (sticker: Sticker) => {
    onSendMessage('sticker', sticker.imageUrl, { stickerCategory: sticker.category });
    setShowStickerPicker(false);
  };

  const handleStopAndSendVoice = () => {
    if (recordingSeconds > 0) {
      onSendMessage('voice', 'ボイスメッセージ', { duration: recordingSeconds });
    }
    setIsRecordingVoice(false);
    setShowPlusMenu(false);
  };

  const handleAddReaction = (msgId: string, emoji: string) => {
    if (onToggleReaction) onToggleReaction(msgId, emoji);
    setSelectedMsgForMenu(null);
  };

  // ファイルバブルのタップ処理
  // シングルタップ → アクションメニュー、ダブルタップ → ダウンロード
  const handleFileTap = (e: React.MouseEvent | React.TouchEvent, msg: Message) => {
    e.stopPropagation();
    const now = Date.now();
    if (lastFileTapRef.current?.id === msg.id && now - lastFileTapRef.current.time < 400) {
      lastFileTapRef.current = null;
      handleDownloadMedia(msg);
    } else {
      lastFileTapRef.current = { id: msg.id, time: now };
      setSelectedMsgForMenu(msg);
    }
  };

  // 送信取消（削除）: チャット表示のみ消す（サーバーのファイルは残す）
  const handleDeleteOwnMessage = (msg: Message) => {    if (onDeleteMessage) onDeleteMessage(msg.id);
    setSelectedMsgForMenu(null);
  };

  // メディアメッセージの削除（ファイルもサーバーから削除）
  const handleMediaDelete = async (msg: Message) => {
    // content はフルURL（http://host/uploads/...）の場合があるためパス部分を抽出
    const urlPath = msg.content.replace(/^https?:\/\/[^/]+/, '');
    if (urlPath.startsWith('/uploads/')) {
      try {
        await fetch(apiUrl('/api/upload'), {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: urlPath }),
        });
      } catch (err) {
        console.error('Failed to delete file from server:', err);
      }
    }
    if (onDeleteMessage) onDeleteMessage(msg.id);
    setMediaToDelete(null);
    if (viewerIndex !== null) closeViewer();
  };

  // メディア（画像・動画・ファイル）をダウンロードする
  const handleDownloadMedia = async (msg: Message) => {
    try {
      const src = msg.content.startsWith('/') ? apiUrl(msg.content) : msg.content;
      const res = await fetch(src);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      const ext = (blob.type.split('/')[1] || 'jpg').split(';')[0];
      a.download = msg.meta?.fileName || `download-${Date.now()}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 15000);
    } catch (err) {
      console.error('Failed to download media:', err);
    }
  };

  // \u9577\u62bc\u3057\u958b\u59cb\uff08\u30c6\u30ad\u30b9\u30c8\u306f\u30a2\u30af\u30b7\u30e7\u30f3\u30e1\u30cb\u30e5\u30fc\u3001\u30e1\u30c7\u30a3\u30a2\u306f\u524a\u9664\u78ba\u8a8d\uff09
  const startLongPress = (msg: Message) => {
    longPressTriggered.current = false;
    if (longPressRef.current) clearTimeout(longPressRef.current);
    longPressRef.current = setTimeout(() => {
      longPressTriggered.current = true;
      longPressRef.current = null;
      if (msg.type === 'image' || msg.type === 'video' || msg.type === 'voice') {
        if (msg.senderId === currentUser.id) setMediaToDelete(msg);
      } else if (msg.type === 'text') {
        setSelectedMsgForMenu(msg);
      }
    }, 600);
  };

  const cancelLongPress = () => {
    if (longPressRef.current) {
      clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  const handleCopyText = (text: string) => {
    navigator.clipboard?.writeText(text);
    setInternalClipboard(text);
    setSelectedMsgForMenu(null);
  };

  // 引用リプライを開始
  const handleStartReply = (msg: Message) => {
    if (onSetReplyingTo) onSetReplyingTo(msg);
    setSelectedMsgForMenu(null);
  };

  const formatMessageTime = (isoStr: string) => {
    if (!isoStr) return '';
    const date = new Date(isoStr);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // 連続する同一送信者の画像メッセージを2列グリッド用にグループ化
  type MsgGroup = { type: 'images'; msgs: Message[]; isMe: boolean } | { type: 'single'; msg: Message };
  const messageGroups: MsgGroup[] = [];
  {
    let i = 0;
    while (i < messages.length) {
      const m = messages[i];
      if (m.type === 'image' && !m.deleted) {
        const group: Message[] = [m];
        let j = i + 1;
        while (
          j < messages.length &&
          messages[j].type === 'image' &&
          !messages[j].deleted &&
          messages[j].senderId === m.senderId &&
          new Date(messages[j].timestamp).getTime() - new Date(group[group.length - 1].timestamp).getTime() < 60000
        ) {
          group.push(messages[j]);
          j++;
        }
        if (group.length > 1) {
          messageGroups.push({ type: 'images', msgs: group, isMe: m.senderId === currentUser.id });
          i = j;
        } else {
          messageGroups.push({ type: 'single', msg: m });
          i++;
        }
      } else {
        messageGroups.push({ type: 'single', msg: m });
        i++;
      }
    }
  }

  // 1対1チャットのヘッダーには相手のアバター・名前を表示
  const partner = !room.isGroup
    ? (room.members.find(m => m.id !== currentUser.id) ?? room.members[0])
    : null;
  const headerName = partner ? partner.name : room.name;
  const headerAvatar = partner ? partner.avatar : room.avatar;

  return (
    <div className="flex-1 flex flex-col bg-[#7494c0] overflow-hidden relative font-sans h-full w-full min-h-0">
      {/* Official LINE Style Chat Room Header */}
      <div className="bg-[#00c300] text-white px-3 py-2.5 flex items-center justify-between z-20 shadow-xs shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={onBack}
            className="p-1 hover:bg-black/10 rounded-full transition text-white cursor-pointer"
            title="戻る"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <div className="flex items-center gap-2.5">
            <img
              src={headerAvatar}
              alt={headerName}
              className="w-9 h-9 rounded-full object-cover border border-white/30 shadow-xs"
            />
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-sm sm:text-base tracking-tight leading-none text-white">{headerName}</h1>
                {isAiRoom && <Sparkles className="w-3.5 h-3.5 text-amber-200" />}
              </div>
              <p className="text-[10px] text-white/80 mt-0.5 font-medium">
                {room.isGroup ? `${room.members.length}人のメンバー` : 'オンライン'}
              </p>
            </div>
          </div>
        </div>

        {/* Top Header Buttons */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => onStartCall('voice')}
            className="p-2 hover:bg-white/10 rounded-full text-white transition cursor-pointer"
            title="音声通話"
          >
            <Phone className="w-4.5 h-4.5" />
          </button>
          <button
            onClick={() => onStartCall('video')}
            className="p-2 hover:bg-white/10 rounded-full text-white transition cursor-pointer"
            title="ビデオ通話"
          >
            <VideoIcon className="w-4.5 h-4.5" />
          </button>
          <button
            onClick={() => setShowChatMenu(!showChatMenu)}
            className="p-2 hover:bg-white/10 rounded-full text-white transition cursor-pointer"
            title="トークメニュー (≡)"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Slide-over Chat Drawer Menu (LINE Style) */}
      {showChatMenu && (
        <div className="absolute inset-0 bg-black/50 z-40 flex justify-end animate-in fade-in duration-150">
          <div className="w-72 bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="p-4 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-sm text-slate-800">トークメニュー</span>
              <button
                onClick={() => setShowChatMenu(false)}
                className="p-1.5 rounded-full hover:bg-slate-200 text-slate-600 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Menu Grid Shortcuts */}
            <div className="p-4 grid grid-cols-3 gap-3 border-b border-slate-100">
              <button
                onClick={() => {
                  setShowChatMenu(false);
                  setIsNotificationsOn(!isNotificationsOn);
                }}
                className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl hover:bg-slate-50 transition cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-700">
                  {isNotificationsOn ? <Bell className="w-5 h-5 text-emerald-600" /> : <BellOff className="w-5 h-5 text-slate-400" />}
                </div>
                <span className="text-[11px] font-bold text-slate-700">
                  {isNotificationsOn ? '通知 ON' : '通知 OFF'}
                </span>
              </button>

              <button
                onClick={() => {
                  setShowChatMenu(false);
                  if (onOpenAlbums) onOpenAlbums();
                }}
                className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl hover:bg-emerald-50 transition cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                  <Images className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-bold text-slate-800">アルバム</span>
              </button>

              <button
                onClick={() => {
                  setShowChatMenu(false);
                  if (mediaMessages.length > 0) {
                    openViewerForMessage(mediaMessages[0].id);
                  } else {
                    alert('このトークにはまだ写真・動画がありません');
                  }
                }}
                className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl hover:bg-slate-50 transition cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-700">
                  <Camera className="w-5 h-5 text-blue-600" />
                </div>
                <span className="text-[11px] font-bold text-slate-700">写真・動画</span>
              </button>
            </div>

            {/* Drawer Links */}
            <div className="p-2 flex-1 space-y-1">
              <button
                onClick={() => {
                  setShowChatMenu(false);
                  if (onOpenAlbums) onOpenAlbums();
                }}
                className="w-full p-3 text-left font-bold text-xs text-slate-800 hover:bg-slate-100 rounded-xl flex items-center justify-between transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <FolderPlus className="w-4 h-4 text-emerald-600" />
                  <span>アルバムの作成・閲覧</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 text-[10px] text-slate-500 text-center">
              LINE公式仕様 トークルーム 設定完了
            </div>
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div
        ref={scrollContainerRef}
        onScroll={handleMessagesScroll}
        className="flex-1 overflow-y-auto min-h-0 p-2 flex flex-col"
        style={{ gap: chatSettings.chatInterval ?? 6 }}
      >
        {/* 過去メッセージ読み込みインジケーター */}
        {isLoadingOlder && (
          <div className="flex justify-center py-2">
            <Loader2 className="w-4 h-4 animate-spin text-white/80" />
          </div>
        )}

        <div className="flex justify-center my-1">
          <span className="px-3.5 py-1 bg-black/15 text-white text-[10px] font-medium rounded-full backdrop-blur-xs">
            {new Date().toLocaleDateString('ja-JP', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              weekday: 'short',
            })}
          </span>
        </div>

        {messageGroups.map((group, gi) => {
          // 複数画像グループ: 2列グリッドで表示
          if (group.type === 'images') {
            const { msgs, isMe } = group;
            const firstMsg = msgs[0];
            const lastMsg = msgs[msgs.length - 1];
            const isRead = lastMsg.readBy && lastMsg.readBy.length > 1;
            return (
              <div key={firstMsg.id + '-grp'} className={`flex items-start gap-1.5 ${isMe ? 'justify-end' : 'justify-start'}`}>
                {!isMe && (
                  <img src={firstMsg.senderAvatar} alt={firstMsg.senderName}
                    className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/20 mt-1" />
                )}
                <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[75%]`}>
                  {!isMe && (
                    <span className="text-[9px] text-white/90 font-bold mb-0.5 ml-0.5">{firstMsg.senderName}</span>
                  )}                  <div className={`flex items-end gap-1 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                    <div
                      className={`grid gap-0.5 ${msgs.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}
                      style={{ maxWidth: msgs.length >= 2 ? 220 : 120 }}
                    >
                      {msgs.map((img) => (
                        <div
                          key={img.id}
                          onClick={() => openViewerForMessage(img.id)}
                          onContextMenu={(e) => { e.preventDefault(); if (isMe) setMediaToDelete(img); }}
                          onTouchStart={() => startLongPress(img)}
                          onTouchEnd={cancelLongPress}
                          onTouchMove={cancelLongPress}
                          className="overflow-hidden rounded-md cursor-pointer group"
                        >
                          <ChatImage
                            src={(() => { const u = (img.meta as any)?.thumbUrl || img.content; return u?.startsWith('/') ? apiUrl(u) : u; })()}
                            alt="画像"
                            className="w-full h-auto object-cover max-h-28 group-hover:opacity-90 transition"
                          />
                        </div>
                      ))}
                    </div>
                    <div className={`flex flex-col text-[9px] text-white/80 font-medium shrink-0 mb-0.5 ${isMe ? 'items-end' : 'items-start'}`}>
                      {isMe && <span className="text-white text-[9px] leading-tight">{isRead ? '既読' : ''}</span>}
                      <span>{formatMessageTime(lastMsg.timestamp)}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          }

          // 通常メッセージ（1件）
          const msg = group.msg;
          const isMe = msg.senderId === currentUser.id;
          const isRead = msg.readBy && msg.readBy.length > 1;
          const msgReactions: Record<string, string[]> = msg.reactions || {};
          const reactionEntries = Object.entries(msgReactions).filter(([, ids]) => ids.length > 0);

          // 送信取消済みメッセージ
          if (msg.deleted) {
            return (
              <div key={msg.id} className={`flex items-start gap-1.5 ${isMe ? 'justify-end' : 'justify-start'}`}>
                {!isMe && (
                  <img src={msg.senderAvatar} alt={msg.senderName}
                    className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/20 shadow-xs mt-1" />
                )}
                <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[80%]`}>
                  <div className="p-2 rounded-xl text-[11px] italic text-slate-500 bg-slate-100/90 border border-slate-200 flex items-center gap-1.5">
                    <RotateCcw className="w-3 h-3" />
                    <span>メッセージの送信を取り消しました</span>
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className={`flex items-start gap-1.5 ${isMe ? 'justify-end' : 'justify-start'}`}>
              {!isMe && (
                <img src={msg.senderAvatar} alt={msg.senderName}
                  className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/20 shadow-xs mt-1" />
              )}

              <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[80%]`}>
                {!isMe && room.isGroup && (
                  <span className="text-[9px] text-white/90 font-bold mb-0.5 ml-0.5">
                    {msg.senderName}
                  </span>
                )}

                <div className={`flex items-end gap-1 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                  {/* Message Content Bubble */}
                  <div
                    onClick={() => !longPressTriggered.current && setSelectedMsgForMenu(selectedMsgForMenu?.id === msg.id ? null : msg)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (msg.type === 'image' || msg.type === 'video' || msg.type === 'voice') {
                        if (msg.senderId === currentUser.id) setMediaToDelete(msg);
                      } else {
                        setSelectedMsgForMenu(msg);
                      }
                    }}
                    onTouchStart={() => startLongPress(msg)}
                    onTouchEnd={cancelLongPress}
                    onTouchMove={cancelLongPress}
                    style={{
                      fontSize: chatSettings.fontSize,
                      borderWidth: chatSettings.bubbleBorderWidth ?? 0,
                      borderRadius: chatSettings.bubbleBorderRadius ?? 12,
                    }}
                    className={`p-2 shadow-xs relative break-words leading-relaxed transition cursor-pointer select-none border ${
                      isMe
                        ? 'bg-[#85e249] text-slate-950 font-normal border-emerald-300/50'
                        : 'bg-white text-slate-900 border-slate-200/90'
                    }`}
                  >
                    {/* 引用リプライ元 */}
                    {msg.replyTo && (
                      <div className={`mb-1 pl-2 border-l-2 rounded-r text-[10px] ${
                        isMe ? 'border-emerald-700/40 bg-black/5' : 'border-emerald-400 bg-slate-50'
                      } py-0.5 pr-1.5`}>
                        <div className="font-bold text-emerald-700/90 leading-tight">{msg.replyTo.senderName}</div>
                        <div className="text-slate-500 line-clamp-1">{msg.replyTo.preview}</div>
                      </div>
                    )}

                    {msg.type === 'text' && <p className="whitespace-pre-wrap">{renderTextWithLinks(msg.content)}</p>}

                    {msg.type === 'sticker' && (
                      <div className="p-0.5">
                        <img src={msg.content} alt="スタンプ"
                          className="w-20 h-20 object-contain rounded hover:scale-105 transition" />
                      </div>
                    )}

                    {msg.type === 'image' && (
                      <div
                        onClick={(e) => { e.stopPropagation(); openViewerForMessage(msg.id); }}
                        className="overflow-hidden rounded-lg cursor-pointer relative group transition hover:opacity-95 shadow-xs"
                        style={{ maxWidth: chatSettings.maxPhotoHeight }}
                        title="タップして全画面表示"
                      >
                        <ChatImage src={(() => { const u = msg.meta?.thumbUrl || msg.content; return u?.startsWith('/') ? apiUrl(u) : u; })()} alt="送信画像"
                          style={{ maxHeight: chatSettings.maxPhotoHeight }}
                          className="w-full object-cover" />
                        <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/50 text-white opacity-0 group-hover:opacity-100 transition backdrop-blur-xs">
                          <Maximize2 className="w-3 h-3" />
                        </div>
                      </div>
                    )}

                    {msg.type === 'video' && (
                      <div
                        onClick={(e) => { e.stopPropagation(); openViewerForMessage(msg.id); }}
                        className="max-w-[160px] overflow-hidden rounded-lg bg-black cursor-pointer relative group shadow-xs"
                        title="タップして全画面表示"
                      >
                        <video src={msg.content} className="w-full h-auto max-h-40 rounded-lg object-cover" preload="metadata" />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 group-hover:bg-black/10 transition">
                          <div className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-xs text-white flex items-center justify-center border border-white/30 group-hover:scale-110 transition">
                            <Play className="w-4 h-4 ml-0.5 fill-current" />
                          </div>
                        </div>
                      </div>
                    )}

                    {msg.type === 'voice' && (
                      <div className="flex items-center gap-2 py-0.5 min-w-[120px]">
                        <button
                          onClick={(e) => { e.stopPropagation(); setPlayingVoiceId(playingVoiceId === msg.id ? null : msg.id); }}
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition ${
                            isMe ? 'bg-white text-[#00c300]' : 'bg-[#00c300] text-white'
                          }`}
                        >
                          {playingVoiceId === msg.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                        </button>
                        <div>
                          <div className="font-bold text-[11px] flex items-center gap-1">
                            <Volume2 className="w-3 h-3" />
                            <span>ボイス</span>
                          </div>
                          <div className="text-[10px] opacity-80">{msg.meta?.duration || 3}秒</div>
                        </div>
                      </div>
                    )}

                    {/* ファイルメッセージ */}
                    {msg.type === 'file' && (
                      <button
                        onClick={(e) => handleFileTap(e, msg)}
                        className={`flex items-center gap-2 py-1 min-w-[160px] max-w-[220px] rounded-lg hover:opacity-80 transition text-left ${
                          isMe ? 'text-slate-950' : 'text-slate-900'
                        }`}
                      >
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isMe ? 'bg-white/40' : 'bg-emerald-100'
                        }`}>
                          <FileText className={`w-5 h-5 ${isMe ? 'text-emerald-900' : 'text-emerald-700'}`} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold truncate">{msg.meta?.fileName || 'ファイル'}</div>
                          <div className="text-[10px] opacity-60 flex items-center gap-1">
                            <Download className="w-3 h-3" />ダブルタップでDL
                          </div>
                        </div>
                      </button>
                    )}

                    {msg.type === 'voice' && (
                      <div className="flex items-center gap-2 py-0.5 min-w-[120px]">
                        <button
                          onClick={(e) => { e.stopPropagation(); setPlayingVoiceId(playingVoiceId === msg.id ? null : msg.id); }}
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition ${
                            isMe ? 'bg-white text-[#00c300]' : 'bg-[#00c300] text-white'
                          }`}
                        >
                          {playingVoiceId === msg.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                        </button>
                        <div>
                          <div className="font-bold text-[11px] flex items-center gap-1">
                            <Volume2 className="w-3 h-3" />
                            <span>ボイス</span>
                          </div>
                          <div className="text-[10px] opacity-80">{msg.meta?.duration || 3}秒</div>
                        </div>
                      </div>
                    )}

                    {/* Reaction Badges */}
                    {reactionEntries.length > 0 && (
                      <div className="absolute -bottom-3 -right-1 flex items-center gap-0.5">
                        {reactionEntries.map(([emoji, ids]) => (
                          <button
                            key={emoji}
                            onClick={(e) => { e.stopPropagation(); handleAddReaction(msg.id, emoji); }}
                            className={`bg-white border px-1 py-0.5 rounded-full text-xs shadow-md flex items-center gap-0.5 transition ${
                              ids.includes(currentUser.id) ? 'border-emerald-400' : 'border-slate-200'
                            }`}
                          >
                            <span>{emoji}</span>
                            {ids.length > 1 && <span className="text-[9px] text-slate-500 font-bold">{ids.length}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Read / Timestamp */}
                  <div className={`flex flex-col font-medium shrink-0 mb-0.5 ${isMe ? 'items-end text-right' : 'items-start'}`}
                    style={{ fontSize: chatSettings.timestampSize, color: 'rgba(255,255,255,0.8)' }}>
                    {isMe && (
                      <span className="font-bold text-white leading-tight">
                        {isRead ? '既読' : ''}
                      </span>
                    )}
                    <span>{formatMessageTime(msg.timestamp)}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Partner Typing Indicator */}
        {isPartnerTyping && (
          <div className="flex items-center gap-2 text-white/90 text-xs italic pl-2 py-1">
            <span className="inline-block w-2 h-2 bg-white rounded-full animate-bounce" />
            <span className="inline-block w-2 h-2 bg-white rounded-full animate-bounce [animation-delay:0.2s]" />
            <span className="inline-block w-2 h-2 bg-white rounded-full animate-bounce [animation-delay:0.4s]" />
            <span className="ml-1 font-medium">相手が入力中...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* LINE Style Message Action Popup */}
      {selectedMsgForMenu && (
        <div
          onClick={() => setSelectedMsgForMenu(null)}
          className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl p-3 shadow-2xl border border-slate-200 space-y-3 max-w-xs w-full animate-in zoom-in-95"
          >
            {/* Reaction Emoji Row */}
            <div className="flex items-center justify-around bg-slate-100 p-2 rounded-xl">
              {['👍', '❤️', '😆', '😲', '😢', '😡'].map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => handleAddReaction(selectedMsgForMenu.id, emoji)}
                  className="text-xl hover:scale-125 transition p-1 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>

            {/* Actions List */}
            <div className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
              <button
                onClick={() => handleStartReply(selectedMsgForMenu)}
                className="w-full py-2.5 text-left flex items-center gap-2 px-2 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-blue-500" />
                <span>リプライ (返信)</span>
              </button>
              {selectedMsgForMenu.type === 'file' && (
                <button
                  onClick={() => { setFileViewMsg(selectedMsgForMenu); setSelectedMsgForMenu(null); }}
                  className="w-full py-2.5 text-left flex items-center gap-2 px-2 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Maximize2 className="w-4 h-4 text-blue-500" />
                  <span>ファイルを見る</span>
                </button>
              )}
              {selectedMsgForMenu.type === 'file' && (
                <button
                  onClick={() => { handleDownloadMedia(selectedMsgForMenu); setSelectedMsgForMenu(null); }}
                  className="w-full py-2.5 text-left flex items-center gap-2 px-2 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4 text-emerald-600" />
                  <span>ダウンロード</span>
                </button>
              )}
              {selectedMsgForMenu.type === 'text' && (
                <button
                  onClick={() => handleCopyText(selectedMsgForMenu.content)}
                  className="w-full py-2.5 text-left flex items-center gap-2 px-2 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-emerald-600" />
                  <span>コピー</span>
                </button>
              )}
              {selectedMsgForMenu.type === 'text' && (
                <button
                  onClick={() => { setTextSelectMsg(selectedMsgForMenu); setSelectedMsgForMenu(null); }}
                  className="w-full py-2.5 text-left flex items-center gap-2 px-2 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Scissors className="w-4 h-4 text-indigo-500" />
                  <span>部分コピー（テキスト選択）</span>
                </button>
              )}
              {internalClipboard && (
                <button
                  onClick={() => { setInputText(prev => prev + internalClipboard); setSelectedMsgForMenu(null); }}
                  className="w-full py-2.5 text-left flex items-center gap-2 px-2 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <ClipboardPaste className="w-4 h-4 text-orange-500" />
                  <span>貼り付け（入力欄に追加）</span>
                </button>
              )}
              {selectedMsgForMenu.senderId === currentUser.id && (
                <button
                  onClick={() => handleDeleteOwnMessage(selectedMsgForMenu)}
                  className="w-full py-2.5 text-left flex items-center gap-2 px-2 hover:bg-slate-50 rounded-lg text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>送信取消</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* テキスト選択モーダル（部分コピー） */}
      {textSelectMsg && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-end justify-center p-4 animate-in fade-in"
          onClick={() => setTextSelectMsg(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-sm space-y-3 p-4 animate-in slide-in-from-bottom-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
              <Scissors className="w-3.5 h-3.5" />
              テキスト選択・コピー
            </div>
            <p className="text-sm text-slate-900 select-text whitespace-pre-wrap break-words p-3 bg-slate-50 rounded-xl border border-slate-200 leading-relaxed min-h-[60px]">
              {textSelectMsg.content}
            </p>
            <p className="text-[10px] text-slate-400">テキストを長押しして範囲選択できます</p>
            <div className="flex gap-2">
              <button
                onClick={() => { handleCopyText(textSelectMsg.content); setTextSelectMsg(null); }}
                className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                全てコピー
              </button>
              <button
                onClick={() => setTextSelectMsg(null)}
                className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ファイルプレビューモーダル */}
      {fileViewMsg && (
        <div className="fixed inset-0 bg-black/70 z-[55] flex flex-col items-center justify-center p-4 animate-in fade-in"
          onClick={() => setFileViewMsg(null)}>
          <div className="w-full max-w-sm bg-white rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}>
            {/* ヘッダー */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <span className="text-sm font-bold text-slate-800 truncate flex-1 mr-2">{fileViewMsg.meta?.fileName || 'ファイル'}</span>
              <button onClick={() => setFileViewMsg(null)} className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
            {/* プレビュー: 画像なら表示、それ以外はファイル情報 */}
            <div className="p-4 flex flex-col items-center gap-4">
              {/\.(jpg|jpeg|png|gif|webp)$/i.test(fileViewMsg.meta?.fileName || '') ? (
                <ChatImage
                  src={fileViewMsg.content.startsWith('/') ? apiUrl(fileViewMsg.content) : fileViewMsg.content}
                  alt={fileViewMsg.meta?.fileName || 'ファイル'}
                  className="w-full rounded-xl object-contain max-h-72"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 py-4">
                  <div className="w-16 h-16 rounded-2xl bg-emerald-100 flex items-center justify-center">
                    <FileText className="w-8 h-8 text-emerald-600" />
                  </div>
                  <span className="text-sm text-slate-600 text-center break-all">{fileViewMsg.meta?.fileName || 'ファイル'}</span>
                </div>
              )}
              <button
                onClick={() => { handleDownloadMedia(fileViewMsg); setFileViewMsg(null); }}
                className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm rounded-xl flex items-center justify-center gap-2 transition"
              >
                <Download className="w-4 h-4" />ダウンロード
              </button>
            </div>
          </div>
        </div>
      )}

      {/* メディア削除確認モーダル */}
      {mediaToDelete && (
        <div
          className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setMediaToDelete(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-xs p-5 space-y-4 animate-in zoom-in-95 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <div className="font-bold text-slate-900 text-sm">
                  {mediaToDelete.type === 'image' ? '画像' : mediaToDelete.type === 'video' ? '動画' : 'ボイス'}を削除
                </div>
                <div className="text-xs text-slate-500 mt-0.5">サーバーからも削除されます</div>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => handleMediaDelete(mediaToDelete)}
                className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 text-white font-bold text-sm rounded-xl"
              >
                削除する
              </button>
              <button
                onClick={() => setMediaToDelete(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm rounded-xl"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden File Input for Image/Video Upload (camera button) */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        multiple
        onChange={handleFileUpload}
        className="hidden"
      />
      {/* Hidden File Input for general file upload */}
      <input
        type="file"
        ref={fileInputAllRef}
        accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.html,.htm,.csv,.md,.json,.zip"
        multiple
        onChange={handleFileAllUpload}
        className="hidden"
      />

      {/* Plus Menu Drawer (Official LINE: Camera, Gallery, File, Location, Contact, Voice) */}
      {showPlusMenu && (
        <div className="bg-white border-t border-slate-200 p-3 grid grid-cols-4 gap-2 animate-in slide-in-from-bottom-2 duration-200 shrink-0 z-20">
          <button
            onClick={() => openImagePicker()}
            className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 transition text-slate-800 cursor-pointer group"
          >
            <Camera className="w-5 h-5 text-emerald-600 group-hover:scale-110 transition" />
            <span className="text-[10px] font-bold">カメラ</span>
          </button>

          <button
            onClick={() => openFilePicker()}
            className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl bg-slate-50 hover:bg-blue-50 border border-slate-200 transition text-slate-800 cursor-pointer group"
          >
            <FileText className="w-5 h-5 text-blue-600 group-hover:scale-110 transition" />
            <span className="text-[10px] font-bold">ファイル</span>
          </button>

          <button
            onClick={() => openImagePicker()}
            className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 transition text-slate-800 cursor-pointer group"
          >
            <Upload className="w-5 h-5 text-indigo-600 group-hover:scale-110 transition" />
            <span className="text-[10px] font-bold">ファイル</span>
          </button>

          <button
            onClick={() => setIsRecordingVoice(!isRecordingVoice)}
            className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl bg-slate-50 hover:bg-rose-50 border border-slate-200 transition text-slate-800 cursor-pointer group"
          >
            <Mic className="w-5 h-5 text-rose-600 group-hover:scale-110 transition" />
            <span className="text-[10px] font-bold">ボイス録音</span>
          </button>
        </div>
      )}

      {/* Voice Recording Overlay */}
      {isRecordingVoice && (
        <div className="bg-red-50 border-t border-red-200 p-3 flex items-center justify-between z-30 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-red-600 animate-ping" />
            <span className="font-bold text-xs text-red-900">
              録音中: {recordingSeconds}秒
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsRecordingVoice(false)}
              className="px-3 py-1 bg-slate-200 text-slate-700 font-bold text-xs rounded-full cursor-pointer"
            >
              キャンセル
            </button>
            <button
              onClick={handleStopAndSendVoice}
              className="px-3.5 py-1 bg-red-600 text-white font-bold text-xs rounded-full shadow cursor-pointer"
            >
              送信
            </button>
          </div>
        </div>
      )}

      {/* Sticker Drawer */}
      {showStickerPicker && (
        <div className="bg-slate-100 border-t border-slate-200 z-30 flex flex-col h-64 animate-in slide-in-from-bottom-2 shrink-0">
          {/* モード切替タブ（絵文字 / スタンプ） */}
          <div className="flex bg-slate-200 border-b border-slate-300 shrink-0">
            <button
              onClick={() => setPickerMode('emoji')}
              className={`flex-1 py-2 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${pickerMode === 'emoji' ? 'bg-white text-emerald-600 border-b-2 border-emerald-500' : 'text-slate-600 hover:text-slate-900'}`}
            >
              😀 絵文字
            </button>
            <button
              onClick={() => setPickerMode('sticker')}
              className={`flex-1 py-2 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${pickerMode === 'sticker' ? 'bg-white text-emerald-600 border-b-2 border-emerald-500' : 'text-slate-600 hover:text-slate-900'}`}
            >
              🐻 スタンプ
            </button>
          </div>

          {pickerMode === 'emoji' ? (
            <>
              {/* 絵文字カテゴリ横スクロール */}
              <div className="flex overflow-x-auto bg-slate-200 border-b border-slate-300 shrink-0 no-scrollbar">
                {EMOJI_CATEGORIES.map((cat, idx) => (
                  <button
                    key={cat.label}
                    onClick={() => setActiveEmojiCategory(idx)}
                    title={cat.label}
                    className={`px-3 py-1.5 text-base shrink-0 transition cursor-pointer ${activeEmojiCategory === idx ? 'bg-white border-b-2 border-emerald-500' : 'hover:bg-slate-100'}`}
                  >
                    {cat.icon}
                  </button>
                ))}
              </div>
              {/* 絵文字グリッド */}
              <div className="flex-1 overflow-y-auto p-2 grid grid-cols-8 sm:grid-cols-10 gap-0.5">
                {EMOJI_CATEGORIES[activeEmojiCategory].emojis.map((emoji, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setInputText(prev => prev + emoji);
                    }}
                    className="text-xl p-1.5 hover:bg-white rounded-lg transition cursor-pointer active:scale-90 leading-none"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {/* スタンプカテゴリ */}
              <div className="flex bg-slate-200 border-b border-slate-300 overflow-x-auto shrink-0 no-scrollbar">
                {STICKER_SETS.map((set, idx) => (
                  <button
                    key={set.category}
                    onClick={() => setActiveStickerTab(idx)}
                    className={`px-4 py-2 text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer ${activeStickerTab === idx ? 'bg-white text-emerald-600 border-b-2 border-emerald-500' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    <span>{set.icon}</span>
                    <span>{set.category}</span>
                  </button>
                ))}
              </div>
              {/* スタンプグリッド */}
              <div className="flex-1 p-3 grid grid-cols-3 sm:grid-cols-4 gap-3 overflow-y-auto">
                {STICKER_SETS[activeStickerTab].stickers.map((stk) => (
                  <button
                    key={stk.id}
                    onClick={() => handleSendSticker(stk)}
                    className="p-2 bg-white rounded-xl border border-slate-200 hover:border-emerald-400 hover:shadow-md transition flex flex-col items-center justify-center gap-1 group cursor-pointer"
                  >
                    <img src={stk.imageUrl} alt={stk.name} className="w-14 h-14 object-cover rounded-md group-hover:scale-105 transition" />
                    <span className="text-[10px] font-bold text-slate-700">{stk.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* File Uploading Status Overlay */}
      {isUploadingFile && (
        <div className="bg-emerald-50 border-t border-emerald-300 px-4 py-2 flex items-center justify-between text-xs text-emerald-800 font-bold z-30 shrink-0">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            <span>ファイルをサーバーへ保存中...</span>
          </div>
          <span className="text-[10px] text-emerald-600 font-normal">少しお待ちください</span>
        </div>
      )}

      {/* 未読/新着へジャンプするボタン */}
      {showJumpButton && (
        <button
          onClick={scrollToBottom}
          className="absolute bottom-20 right-4 z-30 px-3 py-2 bg-white text-emerald-600 font-bold text-xs rounded-full shadow-lg border border-slate-200 flex items-center gap-1 hover:bg-emerald-50 transition animate-in fade-in slide-in-from-bottom-2"
        >
          <ChevronLeft className="w-4 h-4 -rotate-90" />
          <span>新着メッセージ</span>
        </button>
      )}

      {/* 引用リプライ プレビューバー */}
      {replyingTo && (
        <div className="bg-slate-50 border-t border-slate-200 px-3 py-2 flex items-center justify-between gap-2 z-20 shrink-0 animate-in slide-in-from-bottom-1">
          <div className="min-w-0 flex items-center gap-2">
            <div className="w-1 h-8 bg-emerald-400 rounded-full shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-emerald-700 leading-tight">
                {replyingTo.senderName} に返信
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {replyingTo.type === 'text'
                  ? replyingTo.content
                  : replyingTo.type === 'image'
                  ? '画像'
                  : replyingTo.type === 'video'
                  ? '動画'
                  : replyingTo.type === 'sticker'
                  ? 'スタンプ'
                  : 'ボイスメッセージ'}
              </div>
            </div>
          </div>
          <button
            onClick={() => onSetReplyingTo && onSetReplyingTo(null)}
            className="p-1.5 rounded-full hover:bg-slate-200 text-slate-500 transition shrink-0"
            title="返信をキャンセル"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 貼り付けバー（コピー済みテキストがある場合） */}
      {showPasteBar && internalClipboard && (
        <div className="bg-slate-50 border-t border-slate-200 px-3 py-1.5 flex items-center gap-2 z-20 shrink-0 animate-in slide-in-from-bottom-1">
          <ClipboardPaste className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="text-xs text-slate-500 truncate flex-1">{internalClipboard.slice(0, 50)}{internalClipboard.length > 50 ? '…' : ''}</span>
          <button
            type="button"
            onClick={() => { setInputText(prev => prev + internalClipboard); setShowPasteBar(false); }}
            className="px-3 py-1 bg-emerald-500 text-white text-xs font-bold rounded-full shrink-0"
          >
            貼り付け
          </button>
          <button type="button" onClick={() => setShowPasteBar(false)} className="p-1 text-slate-400 shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Official LINE Style Bottom Input Form Bar */}
      <form
        onSubmit={(e) => e.preventDefault()}
        className="bg-white px-2 py-1.5 border-t border-slate-200 flex items-center gap-1.5 z-30 shrink-0 shadow-lg"
      >
        {/* テキスト入力中はアイコンを非表示にして横幅いっぱいに入力欄を展開 */}
        {!inputText.trim() && (
          <>
            {/* Camera Button (写真のみ) */}
            <button
              type="button"
              onClick={() => openImagePicker()}
              className="p-2 rounded-full text-slate-500 hover:bg-slate-100 transition shrink-0 cursor-pointer"
              title="写真撮影"
            >
              <Camera className="w-5 h-5" />
            </button>

            {/* File Button (すべてのファイル) */}
            <button
              type="button"
              onClick={() => openFilePicker()}
              className="p-2 rounded-full text-slate-500 hover:bg-slate-100 transition shrink-0 cursor-pointer"
              title="ファイル送信"
            >
              <FileText className="w-5 h-5" />
            </button>
          </>
        )}

        {/* 4. Text Input: textarea で改行対応（Enterキーは改行、送信は右の送信ボタン） */}
        <div className="flex-1 relative min-w-0 flex items-center">
          <textarea
            rows={1}
            value={inputText}
            onChange={(e) => {
              setInputText(e.target.value);
              onSendTypingStatus(e.target.value.length > 0);
              // 高さを内容に合わせて自動調整
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={(e) => {
              // Enter キーは常に改行。送信は送信ボタンのみ。
              if (e.key === 'Enter') {
                e.stopPropagation();
                // デフォルト動作（改行挿入）をそのまま通す
              }
            }}
            enterKeyHint="enter"
            onFocus={() => { if (internalClipboard) setShowPasteBar(true); }}
            onBlur={() => setTimeout(() => setShowPasteBar(false), 200)}
            placeholder="メッセージを入力..."
            className="w-full bg-slate-100 border border-slate-200 focus:border-[#00c300] focus:bg-white rounded-2xl pl-3.5 pr-10 py-2 text-xs sm:text-sm text-slate-900 font-medium placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00c300]/20 transition resize-none overflow-hidden leading-relaxed"
            style={{ minHeight: '36px', maxHeight: '120px' }}
          />
          {/* Inside right Sticker button */}
          <button
            type="button"
            onClick={() => {
              setShowStickerPicker(!showStickerPicker);
              setShowPlusMenu(false);
            }}
            className={`absolute right-1.5 bottom-1.5 p-1.5 rounded-full transition shrink-0 cursor-pointer ${
              showStickerPicker ? 'bg-emerald-100 text-[#00c300]' : 'text-slate-400 hover:text-slate-600'
            }`}
            title="スタンプ"
          >
            <Smile className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* 5. 常に送信ボタンを表示 */}
        <button
          type="button"
          onClick={() => handleSendText()}
          className="p-2.5 bg-[#00c300] hover:bg-[#00b000] text-white rounded-full transition shrink-0 shadow-sm cursor-pointer active:scale-95 flex items-center justify-center"
          title="送信"
        >
          <Send className="w-4 h-4 fill-current ml-0.5" />
        </button>
      </form>

      {/* Fullscreen Media Lightbox Modal */}
      {viewerIndex !== null && mediaMessages[viewerIndex] && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col justify-between select-none animate-in fade-in duration-200">
          {/* Top Control Bar: 左上に← 戻るボタン */}
          <div className="p-3 flex items-center justify-between text-white bg-gradient-to-b from-black/80 to-transparent z-20">
            <button
              onClick={closeViewer}
              className="p-2.5 rounded-full bg-white/10 hover:bg-white/25 active:scale-90 text-white transition flex items-center justify-center cursor-pointer shadow-lg border border-white/20"
              title="戻る"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <div className="flex items-center gap-3">
              <span className="px-2.5 py-1 bg-white/20 rounded-full text-xs font-bold tracking-wider">
                {viewerIndex + 1} / {mediaMessages.length}
              </span>
              <div className="flex items-center gap-2">
                <img
                  src={mediaMessages[viewerIndex].senderAvatar}
                  alt={mediaMessages[viewerIndex].senderName}
                  className="w-7 h-7 rounded-full object-cover border border-white/30"
                />
                <div className="flex flex-col">
                  <span className="text-xs font-bold leading-none">{mediaMessages[viewerIndex].senderName}</span>
                  <span className="text-[10px] text-slate-300 mt-0.5">
                    {mediaMessages[viewerIndex].timestamp}
                  </span>
                </div>
              </div>
              {/* ダウンロード・削除ボタン */}
              <button
                onClick={(e) => { e.stopPropagation(); handleDownloadMedia(mediaMessages[viewerIndex]); }}
                className="p-2.5 rounded-full bg-white/10 hover:bg-white/25 active:scale-90 text-white transition flex items-center justify-center cursor-pointer border border-white/20"
                title="ダウンロード"
              >
                <Download className="w-5 h-5" />
              </button>
              {mediaMessages[viewerIndex].senderId === currentUser.id && (
                <button
                  onClick={(e) => { e.stopPropagation(); setMediaToDelete(mediaMessages[viewerIndex]); }}
                  className="p-2.5 rounded-full bg-rose-500/30 hover:bg-rose-500/60 active:scale-90 text-white transition flex items-center justify-center cursor-pointer border border-white/20"
                  title="削除"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>

          {/* Center Main Stage (Drag / Swipeable Area) */}
          <div
            className="flex-1 relative flex items-center justify-center overflow-hidden touch-none"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onMouseDown={handleTouchStart}
            onMouseMove={handleTouchMove}
            onMouseUp={handleTouchEnd}
            onMouseLeave={handleTouchEnd}
          >
            {/* Left Nav Button */}
            {viewerIndex > 0 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  goToPrevMedia();
                }}
                className="absolute left-3 p-3 rounded-full bg-black/50 hover:bg-black/80 text-white backdrop-blur-xs z-30 border border-white/20 transition cursor-pointer"
                title="前の画像 (←)"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            {/* Media Content with Drag Transform */}
            <div
              className="max-w-full max-h-full p-4 flex items-center justify-center transition-transform duration-75 ease-out cursor-grab active:cursor-grabbing"
              style={{
                transform: `translateX(${dragOffsetX}px) rotate(${dragOffsetX * 0.02}deg)`,
              }}
            >
              {mediaMessages[viewerIndex].type === 'video' ? (
                <video
                  src={mediaMessages[viewerIndex].content}
                  controls
                  autoPlay
                  className="max-h-[78vh] w-auto max-w-full rounded-2xl shadow-2xl object-contain bg-black"
                />
              ) : (
                <ChatImage
                  src={mediaMessages[viewerIndex].content}
                  alt="全画面表示画像"
                  className="max-h-[78vh] w-auto max-w-full rounded-2xl shadow-2xl object-contain pointer-events-none"
                />
              )}
            </div>

            {/* Right Nav Button */}
            {viewerIndex < mediaMessages.length - 1 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  goToNextMedia();
                }}
                className="absolute right-3 p-3 rounded-full bg-black/50 hover:bg-black/80 text-white backdrop-blur-xs z-30 border border-white/20 transition cursor-pointer"
                title="次の画像 (→)"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {/* Bottom Thumbnails Navigation */}
          {mediaMessages.length > 1 && (
            <div className="p-3 bg-gradient-to-t from-black/90 to-transparent z-20 flex justify-center gap-2 overflow-x-auto no-scrollbar">
              {mediaMessages.map((m, idx) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setViewerIndex(idx);
                    setDragOffsetX(0);
                  }}
                  className={`relative w-12 h-12 rounded-xl overflow-hidden border-2 transition shrink-0 cursor-pointer ${
                    viewerIndex === idx
                      ? 'border-emerald-400 scale-110 shadow-md ring-2 ring-emerald-400/50'
                      : 'border-white/30 opacity-60 hover:opacity-100'
                  }`}
                >
                  {m.type === 'video' ? (
                    <video src={m.content} className="w-full h-full object-cover" />
                  ) : (
                    <ChatImage src={m.content} alt="thumb" className="w-full h-full object-cover" />
                  )}
                  {m.type === 'video' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
                      <Film className="w-3.5 h-3.5" />
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
