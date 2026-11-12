import { useState, useEffect, useRef } from 'react';
import {
  FiSend,
  FiX,
  FiMic,
  FiZap,
  FiChevronLeft,
  FiChevronRight
} from 'react-icons/fi';

const QUICK_PROMPTS = [
  { label: '💡 PP 20/2026 UMKM', text: 'Bagaimana cara perhitungan pajak PP 20/2026 untuk UMKM 0,5%?' },
  { label: '🔑 Lupa EFIN', text: 'Bagaimana syarat dan cara aktivasi atau pemulihan lupa EFIN?' },
  { label: '🕒 Jam Loket KPP', text: 'Berapa jam operasional loket pelayanan TPT KPP Pratama Rengat hari ini?' },
  { label: '📑 Solusi Coretax', text: 'Bagaimana solusi jika seksi pengawasan kosong di portal Coretax?' },
  { label: '📋 Syarat NPWP', text: 'Apa saja syarat membuat NPWP baru secara online?' },
  { label: '🧾 Buat Kode Billing', text: 'Bagaimana cara meminta atau membuat kode billing pembayaran pajak?' },
  { label: '🏡 Pajak Tanah PHTB', text: 'Bagaimana cara menghitung dan validasi PPh pengalihan tanah/bangunan (PHTB)?' },
  { label: '🎁 Bebas Sanksi 100%', text: 'Bagaimana syarat mendapatkan fasilitas penghapusan sanksi denda 100% KEP-239/PJ/2026?' }
];

const ChatInput = ({ onSend, disabled, isHumanMode = false, placeholder }) => {
  const [inputValue, setInputValue] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const recognitionRef = useRef(null);
  const inputRef = useRef(null);
  const carouselRef = useRef(null);
  const isDraggingRef = useRef(false);
  const dragDistanceRef = useRef(0);
  const startXRef = useRef(0);
  const scrollLeftRef = useRef(0);
  const lastSendTimeRef = useRef(0);

  const checkScroll = () => {
    if (carouselRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = carouselRef.current;
      setCanScrollLeft(scrollLeft > 6);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 6);
    }
  };

  useEffect(() => {
    const timer = setTimeout(checkScroll, 200);
    window.addEventListener('resize', checkScroll);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', checkScroll);
    };
  }, []);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      setVoiceSupported(true);
      const recognition = new SpeechRecognition();
      recognition.lang = 'id-ID';
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        setInputValue(transcript);
        setIsListening(false);
        inputRef.current?.focus();
      };

      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
    }
  }, []);

  const scrollCarousel = (direction) => {
    if (carouselRef.current) {
      const offset = direction === 'left' ? -140 : 140;
      carouselRef.current.scrollBy({ left: offset, behavior: 'smooth' });
      setTimeout(checkScroll, 250);
    }
  };

  // Geser dengan roda mouse secara horizontal
  const handleWheel = (e) => {
    if (carouselRef.current && e.deltaY !== 0) {
      carouselRef.current.scrollLeft += e.deltaY * 0.85;
      checkScroll();
    }
  };

  // Drag-to-scroll dengan mouse
  const handleMouseDown = (e) => {
    if (!carouselRef.current) return;
    isDraggingRef.current = true;
    dragDistanceRef.current = 0;
    startXRef.current = e.pageX - carouselRef.current.offsetLeft;
    scrollLeftRef.current = carouselRef.current.scrollLeft;
  };

  const handleMouseMove = (e) => {
    if (!isDraggingRef.current || !carouselRef.current) return;
    const x = e.pageX - carouselRef.current.offsetLeft;
    const walk = (x - startXRef.current) * 1.35;
    dragDistanceRef.current = Math.abs(walk);
    if (Math.abs(walk) > 4) {
      e.preventDefault();
      carouselRef.current.scrollLeft = scrollLeftRef.current - walk;
      checkScroll();
    }
  };

  const handleMouseUpOrLeave = () => {
    isDraggingRef.current = false;
    // Beri jeda sangat singkat agar event onClick tahu apakah barusan drag nyata atau klik biasa
    setTimeout(() => {
      dragDistanceRef.current = 0;
    }, 120);
  };

  const toggleVoice = () => {
    if (!recognitionRef.current) return;
    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      recognitionRef.current.start();
      setIsListening(true);
    }
  };

  const handleSend = () => {
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    if (disabled && !isHumanMode) return;

    // Rate-limiting anti-spam: cegah spam klik/Enter beruntun (< 400ms)
    const now = Date.now();
    if (now - lastSendTimeRef.current < 400) {
      return;
    }
    lastSendTimeRef.current = now;

    onSend(trimmed);
    setInputValue('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handlePromptClick = (text) => {
    if (disabled && !isHumanMode) return;

    // Rate-limiting anti-spam chip klik
    const now = Date.now();
    if (now - lastSendTimeRef.current < 400) {
      return;
    }
    lastSendTimeRef.current = now;

    onSend(text);
  };

  return (
    <>
      <style>
        {`
          @keyframes micPulse {
            0%, 100% { box-shadow: 0 0 0 0 rgba(220, 53, 69, 0.4); }
            50%       { box-shadow: 0 0 0 8px rgba(220, 53, 69, 0); }
          }
          .chat-input-field:focus {
            outline: none;
            border-color: #0056B3 !important;
            box-shadow: 0 0 0 3px rgba(0, 86, 179, 0.12) !important;
          }
          .send-btn:hover:not(:disabled) {
            background: #003d82 !important;
            transform: scale(1.05);
          }
          .send-btn:disabled {
            opacity: 0.4;
            cursor: not-allowed;
          }
          .voice-btn:hover:not(:disabled) {
            background: rgba(0, 86, 179, 0.08) !important;
          }
          .chat-carousel-track {
            display: flex;
            align-items: center;
            gap: 6px;
            overflow-x: auto;
            scroll-behavior: smooth;
            -webkit-overflow-scrolling: touch;
          }
          /* Scrollbar tipis dan estetik agar pengguna tahu ada opsi di kanan */
          .chat-carousel-track::-webkit-scrollbar {
            height: 3px;
          }
          .chat-carousel-track::-webkit-scrollbar-track {
            background: rgba(0, 0, 0, 0.04);
            border-radius: 4px;
          }
          .chat-carousel-track::-webkit-scrollbar-thumb {
            background: #CBD5E1;
            border-radius: 4px;
          }
          .chat-carousel-track::-webkit-scrollbar-thumb:hover {
            background: #0056B3;
          }
          .quick-prompt-chip {
            white-space: nowrap;
            background: #FFFFFF;
            color: #1E293B;
            border: 1px solid #CBD5E1;
            padding: 5px 11px;
            border-radius: 16px;
            font-size: 11.5px;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.2s ease;
            flex-shrink: 0;
            user-select: none;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
          }
          .quick-prompt-chip:hover {
            background: #0056B3;
            color: #FFFFFF;
            border-color: #0056B3;
            transform: translateY(-1px);
            box-shadow: 0 2px 6px rgba(0, 86, 179, 0.25);
          }
          .chat-carousel-arrow {
            position: absolute;
            top: 50%;
            transform: translateY(-50%);
            width: 22px;
            height: 22px;
            border-radius: 50%;
            background-color: #0A2540;
            color: #FFFFFF;
            border: none;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            z-index: 5;
            box-shadow: 0 2px 6px rgba(10, 37, 64, 0.3);
            transition: all 0.15s ease;
          }
          .chat-carousel-arrow:hover {
            background-color: #0056B3;
            transform: translateY(-50%) scale(1.12);
          }
          .chat-carousel-arrow-left {
            left: 2px;
          }
          .chat-carousel-arrow-right {
            right: 2px;
          }
          .clear-input-btn {
            background: none;
            border: none;
            color: #94A3B8;
            cursor: pointer;
            padding: 4px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 50%;
            transition: color 0.15s;
          }
          .clear-input-btn:hover {
            color: #475569;
            background: #F1F5F9;
          }
        `}
      </style>

      {/* Indikator mode live chat */}
      {isHumanMode && (
        <div style={{
          padding: '6px 14px 2px',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          fontSize: '11px',
          color: '#059669',
          fontWeight: 600,
          backgroundColor: '#F0FDF4'
        }}>
          <span style={{
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            background: '#10B981',
            boxShadow: '0 0 6px #10B981',
            display: 'inline-block',
            animation: 'micPulse 1.5s infinite',
          }} />
          Terhubung ke Petugas Loket — pesan langsung diterima
        </div>
      )}

      {/* Quick Suggestion Chips Carousel */}
      {!isHumanMode && (
        <div style={{
          padding: '6px 10px 5px',
          backgroundColor: '#FAFCFF',
          borderTop: '1px solid #E2E8F0',
          position: 'relative'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '4px',
            padding: '0 2px'
          }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: 700,
              color: '#0056B3'
            }} title="Saran Pertanyaan Cepat">
              <FiZap size={13} color="#0056B3" />
              <span>Pertanyaan Cepat (Geser ⇄):</span>
            </span>
          </div>

          <div style={{ position: 'relative' }}>
            {canScrollLeft && (
              <button
                type="button"
                onClick={() => scrollCarousel('left')}
                className="chat-carousel-arrow chat-carousel-arrow-left"
                aria-label="Geser pertanyaan ke kiri"
                title="Geser ke kiri"
              >
                <FiChevronLeft size={13} />
              </button>
            )}

            <div
              ref={carouselRef}
              onScroll={checkScroll}
              onWheel={handleWheel}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUpOrLeave}
              onMouseLeave={handleMouseUpOrLeave}
              className="chat-carousel-track"
              style={{
                cursor: 'grab',
                paddingLeft: canScrollLeft ? '22px' : '2px',
                paddingRight: canScrollRight ? '22px' : '2px',
                paddingBottom: '4px',
                paddingTop: '2px'
              }}
            >
              {QUICK_PROMPTS.map((prompt, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="quick-prompt-chip"
                  onClick={() => {
                    if (dragDistanceRef.current > 10) return;
                    handlePromptClick(prompt.text);
                  }}
                  disabled={disabled}
                  title={`Klik untuk bertanya: ${prompt.label}`}
                >
                  {prompt.label}
                </button>
              ))}
            </div>

            { canScrollRight && (
              <button
                type="button"
                onClick={() => scrollCarousel('right')}
                className="chat-carousel-arrow chat-carousel-arrow-right"
                aria-label="Geser ke kanan untuk melihat pertanyaan lainnya"
                title="Geser ke kanan"
              >
                <FiChevronRight size={13} />
              </button>
            )}
        </div>
        </div >
      )}

<div style={{
  padding: '8px 12px 12px',
  backgroundColor: isHumanMode ? '#F0FDF4' : '#FFFFFF',
  borderTop: isHumanMode ? '2px solid #10B981' : '1px solid #E9ECEF',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  transition: 'all 0.3s',
}}>
  {/* Voice button */}
  {voiceSupported && (
    <button
      type="button"
      className="voice-btn"
      onClick={toggleVoice}
      disabled={disabled && !isHumanMode}
      title={isListening ? 'Stop mendengarkan' : 'Ketuk untuk berbicara (id-ID)'}
      style={{
        flexShrink: 0,
        width: '38px',
        height: '38px',
        borderRadius: '50%',
        border: 'none',
        background: isListening ? '#DC3545' : 'transparent',
        color: isListening ? '#FFF' : '#64748B',
        cursor: (disabled && !isHumanMode) ? 'not-allowed' : 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '16px',
        transition: 'all 0.2s',
        animation: isListening ? 'micPulse 1.2s infinite' : 'none',
      }}
    >
      <FiMic size={18} />
    </button>
  )}

  {/* Text input wrapper */}
  <div style={{
    flex: 1,
    position: 'relative',
    display: 'flex',
    alignItems: 'center'
  }}>
    <input
      ref={inputRef}
      className="chat-input-field"
      type="text"
      value={inputValue}
      onChange={(e) => setInputValue(e.target.value)}
      onKeyDown={handleKeyDown}
      disabled={disabled && !isHumanMode}
      placeholder={
        isListening
          ? '🎤 Sedang mendengarkan ucapan Anda...'
          : placeholder
            ? placeholder
            : isHumanMode
              ? 'Ketik pesan untuk petugas loket...'
              : 'Ketik pertanyaan atau pilih tombol...'
      }
      style={{
        width: '100%',
        padding: '10px 36px 10px 14px',
        border: isHumanMode ? '1.5px solid #10B981' : '1.5px solid #CBD5E1',
        borderRadius: '24px',
        fontSize: '13.5px',
        color: '#1F2937',
        backgroundColor: (disabled && !isHumanMode) ? '#F8F9FA' : '#FFF',
        transition: 'border-color 0.2s, box-shadow 0.2s',
        fontFamily: 'inherit',
      }}
    />

    {inputValue && (
      <button
        type="button"
        className="clear-input-btn"
        onClick={() => {
          setInputValue('');
          inputRef.current?.focus();
        }}
        title="Hapus input"
        style={{
          position: 'absolute',
          right: '10px',
          top: '50%',
          transform: 'translateY(-50%)',
        }}
      >
        <FiX size={15} />
      </button>
    )}
  </div>

  {/* Send button */}
  <button
    type="button"
    className="send-btn"
    onClick={handleSend}
    disabled={(disabled && !isHumanMode) || !inputValue.trim()}
    title="Kirim Pesan"
    style={{
      flexShrink: 0,
      width: '38px',
      height: '38px',
      borderRadius: '50%',
      border: 'none',
      background: isHumanMode
        ? 'linear-gradient(135deg, #059669, #065F46)'
        : 'linear-gradient(135deg, #0056B3, #002B49)',
      color: '#FFF',
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '15px',
      transition: 'all 0.2s',
      boxShadow: '0 2px 6px rgba(0, 86, 179, 0.25)'
    }}
  >
    <FiSend size={15} style={{ marginLeft: '1px' }} />
  </button>
</div>
    </>
  );
};

export default ChatInput;
