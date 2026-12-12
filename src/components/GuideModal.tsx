import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  HelpCircle,
  Languages,
  MessageSquarePlus,
  Play,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  GUIDE_CHAPTERS,
  GUIDE_COLORS,
  GUIDE_FAQ_ITEMS,
  type GuideChapter,
  type GuideFaqItem,
  type GuideQuickAction,
} from '../data/guideManualData';
import { translations } from '../i18n';
import type { Language } from '../types';

interface GuideModalProps {
  isOpen: boolean;
  lang: Language;
  initialSection?: string;
  initialTab?: 'manual' | 'discussion';
  onClose: () => void;
  onQuickAction?: (action: GuideQuickAction) => void;
}

type GuideFaqCategoryFilter = 'all' | GuideFaqItem['category'];

interface GuideDiscussionNote {
  id: string;
  author: string;
  category: GuideFaqItem['category'];
  text: string;
  createdAt: string;
  resolved: boolean;
}

interface LeaderArrow {
  stepNum: number;
  color: string;
  path: string;
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  isActive: boolean;
}

const DISCUSSION_NOTES_STORAGE_KEY = 'ga_guide_discussion_notes_v1';

const CATEGORY_LABELS: Record<
  GuideFaqCategoryFilter,
  { fr: string; en: string; es: string; ar: string }
> = {
  all: { fr: 'Tout', en: 'All', es: 'Todo', ar: 'الكل' },
  qr: { fr: 'Codes QR', en: 'QR Codes', es: 'Códigos QR', ar: 'رموز QR' },
  inventory: { fr: 'Stock & Produits', en: 'Stock & Items', es: 'Stock y Artículos', ar: 'المخزون والقطع' },
  caisse: { fr: 'Caisse & BL', en: 'POS & Delivery Notes', es: 'Caja y Albaranes', ar: 'الصندوق والفواتير' },
  sync: { fr: 'Sync & Cloud', en: 'Sync & Cloud', es: 'Sincr. y Nube', ar: 'المزامنة والسحابة' },
  security: { fr: 'Sécurité & Licence', en: 'Security & License', es: 'Seguridad y Licencia', ar: 'الأمان والترخيص' },
  general: { fr: 'Général', en: 'General', es: 'General', ar: 'عام' },
};

function loadDiscussionNotes(): GuideDiscussionNote[] {
  try {
    const raw = window.localStorage.getItem(DISCUSSION_NOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GuideDiscussionNote =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.text === 'string' &&
        typeof item.createdAt === 'string'
    );
  } catch {
    return [];
  }
}

function saveDiscussionNotes(notes: GuideDiscussionNote[]): void {
  try {
    window.localStorage.setItem(DISCUSSION_NOTES_STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // Ignore storage quota errors
  }
}

export function GuideModal({
  isOpen,
  lang,
  initialSection,
  initialTab,
  onClose,
  onQuickAction,
}: GuideModalProps) {
  const [guideLang, setGuideLang] = useState<Language>(lang);
  const [activeTab, setActiveTab] = useState<'manual' | 'discussion'>(initialTab || 'manual');
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [activePlateIdx, setActivePlateIdx] = useState(0);
  const [activeStepNum, setActiveStepNum] = useState<number | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Discussion & FAQ state
  const [faqSearch, setFaqSearch] = useState('');
  const [faqCategory, setFaqCategory] = useState<GuideFaqCategoryFilter>('all');
  const [notes, setNotes] = useState<GuideDiscussionNote[]>(() => loadDiscussionNotes());
  const [noteAuthor, setNoteAuthor] = useState('');
  const [noteCategory, setNoteCategory] = useState<GuideFaqItem['category']>('general');
  const [noteText, setNoteText] = useState('');

  // Dynamic Bézier leader arrows measurement
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [leaderArrows, setLeaderArrows] = useState<LeaderArrow[]>([]);

  const isGuideRtl = guideLang === 'ar';
  const isGuideEn = guideLang === 'en';
  const isGuideEs = guideLang === 'es';
  const t = translations[guideLang];

  const guideBase = useMemo(() => {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
    return `${base}guide-utilisateur`;
  }, []);

  // Flatten all 36 plates for global numbering & sequential Prev/Next
  const flatPlates = useMemo(() => {
    const list: Array<{ chapterIdx: number; plateIdx: number; chapter: GuideChapter; screenId: string }> = [];
    GUIDE_CHAPTERS.forEach((chapter, cIdx) => {
      chapter.plates.forEach((plate, pIdx) => {
        list.push({ chapterIdx: cIdx, plateIdx: pIdx, chapter, screenId: plate.screenId });
      });
    });
    return list;
  }, []);

  // Reset / locate initial target when opening
  useEffect(() => {
    if (!isOpen) return;
    setGuideLang(lang);
    setActiveTab(initialTab || 'manual');
    setActiveStepNum(null);
    setImgFailed(false);

    if (initialSection) {
      const chapIndex = GUIDE_CHAPTERS.findIndex((c) => c.id === initialSection);
      if (chapIndex >= 0) {
        setActiveChapterIdx(chapIndex);
        setActivePlateIdx(0);
        return;
      }
      const plateMatch = flatPlates.find((p) => p.screenId === initialSection);
      if (plateMatch) {
        setActiveChapterIdx(plateMatch.chapterIdx);
        setActivePlateIdx(plateMatch.plateIdx);
        return;
      }
    }
    setActiveChapterIdx(0);
    setActivePlateIdx(0);
  }, [isOpen, lang, initialSection, initialTab, flatPlates]);

  // Persist notes
  useEffect(() => {
    saveDiscussionNotes(notes);
  }, [notes]);

  const currentChapter = GUIDE_CHAPTERS[activeChapterIdx] || GUIDE_CHAPTERS[0];
  const currentPlate = currentChapter.plates[activePlateIdx] || currentChapter.plates[0];
  const globalIndex = useMemo(
    () =>
      Math.max(
        0,
        flatPlates.findIndex(
          (item) => item.chapterIdx === activeChapterIdx && item.plateIdx === activePlateIdx
        )
      ),
    [flatPlates, activeChapterIdx, activePlateIdx]
  );

  const assetLang = isGuideRtl ? 'ar' : 'fr';
  const screenSrc = `${guideBase}/screens/${assetLang}/${currentPlate.screenId}.webp`;
  const currentPdfHref = `${guideBase}/guide-utilisateur-gestion-antiquites${isGuideRtl ? '-ar' : ''}.pdf`;
  const otherPdfHref = `${guideBase}/guide-utilisateur-gestion-antiquites${isGuideRtl ? '' : '-ar'}.pdf`;
  const currentHtmlHref = `${guideBase}/guide-utilisateur-gestion-antiquites${isGuideRtl ? '-ar' : ''}.html`;

  const jumpToPlate = useCallback(
    (chapterId: string, screenId?: string) => {
      const cIdx = GUIDE_CHAPTERS.findIndex((c) => c.id === chapterId);
      if (cIdx < 0) return;
      const chap = GUIDE_CHAPTERS[cIdx];
      let pIdx = 0;
      if (screenId) {
        const found = chap.plates.findIndex((p) => p.screenId === screenId);
        if (found >= 0) pIdx = found;
      }
      setActiveChapterIdx(cIdx);
      setActivePlateIdx(pIdx);
      setActiveStepNum(null);
      setImgFailed(false);
      setActiveTab('manual');
    },
    []
  );

  const goPrevPlate = useCallback(() => {
    if (globalIndex <= 0) return;
    const target = flatPlates[globalIndex - 1];
    setActiveChapterIdx(target.chapterIdx);
    setActivePlateIdx(target.plateIdx);
    setActiveStepNum(null);
    setImgFailed(false);
  }, [flatPlates, globalIndex]);

  const goNextPlate = useCallback(() => {
    if (globalIndex >= flatPlates.length - 1) return;
    const target = flatPlates[globalIndex + 1];
    setActiveChapterIdx(target.chapterIdx);
    setActivePlateIdx(target.plateIdx);
    setActiveStepNum(null);
    setImgFailed(false);
  }, [flatPlates, globalIndex]);

  // Compute dynamic leader arrows between step cards and phone anchors on desktop/tablet >= 640px
  const recomputeArrows = useCallback(() => {
    const container = splitContainerRef.current;
    if (!container || activeTab !== 'manual' || !isOpen) {
      setLeaderArrows([]);
      return;
    }
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      setLeaderArrows([]);
      return;
    }

    const cRect = container.getBoundingClientRect();
    if (cRect.width <= 0 || cRect.height <= 0) {
      setLeaderArrows([]);
      return;
    }
    setContainerSize({ w: cRect.width, h: cRect.height });

    const nextArrows: LeaderArrow[] = [];
    for (const step of currentPlate.steps) {
      const cardEl = container.querySelector<HTMLElement>(`[data-guide-card="${step.num}"]`);
      const anchorEl = container.querySelector<SVGElement | HTMLElement>(
        `[data-guide-anchor="${step.num}"]`
      );
      if (!cardEl || !anchorEl) continue;

      const cardRect = cardEl.getBoundingClientRect();
      const anchorRect = anchorEl.getBoundingClientRect();
      if (cardRect.width === 0 || anchorRect.width === 0) continue;

      // Determine horizontal relationship between card and anchor (handles both LTR and RTL layouts)
      const cardCenterX = cardRect.left + cardRect.width / 2;
      const anchorCenterX = anchorRect.left + anchorRect.width / 2;
      const cardIsLeftOfAnchor = cardCenterX < anchorCenterX;

      const sx = (cardIsLeftOfAnchor ? cardRect.right : cardRect.left) - cRect.left;
      const sy = cardRect.top + cardRect.height / 2 - cRect.top;
      const tx = (cardIsLeftOfAnchor ? anchorRect.left : anchorRect.right) - cRect.left;
      const ty = anchorRect.top + anchorRect.height / 2 - cRect.top;

      const dx = Math.abs(tx - sx);
      const curveOffset = Math.max(28, Math.min(84, dx * 0.48));
      const dirSign = cardIsLeftOfAnchor ? 1 : -1;
      const cx1 = sx + dirSign * curveOffset;
      const cx2 = tx - dirSign * curveOffset;

      const color = GUIDE_COLORS[(step.num - 1) % GUIDE_COLORS.length];
      const path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${cx1.toFixed(1)} ${sy.toFixed(1)}, ${cx2.toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;
      nextArrows.push({
        stepNum: step.num,
        color,
        path,
        sx,
        sy,
        tx,
        ty,
        isActive: activeStepNum === null || activeStepNum === step.num,
      });
    }
    setLeaderArrows(nextArrows);
  }, [activeTab, isOpen, currentPlate, activeStepNum]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'manual') return;
    const rafId = window.requestAnimationFrame(() => recomputeArrows());
    const container = splitContainerRef.current;
    let observer: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => recomputeArrows());
      observer.observe(container);
    }
    const onResize = () => recomputeArrows();
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (observer) observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [isOpen, activeTab, activeChapterIdx, activePlateIdx, guideLang, activeStepNum, recomputeArrows]);

  // FAQ filtering
  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return GUIDE_FAQ_ITEMS.filter((faq) => {
      if (faqCategory !== 'all' && faq.category !== faqCategory) return false;
      if (!q) return true;
      const hay = `${faq.questionFr} ${faq.answerFr} ${faq.bulletsFr.join(' ')} ${faq.questionEn} ${faq.answerEn} ${faq.bulletsEn.join(' ')} ${faq.questionEs} ${faq.answerEs} ${faq.bulletsEs.join(' ')} ${faq.questionAr} ${faq.answerAr} ${faq.bulletsAr.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [faqSearch, faqCategory]);

  // Live suggested FAQs as user types a note (>= 3 chars)
  const suggestedFaqsForNote = useMemo(() => {
    const raw = noteText.trim().toLowerCase();
    if (raw.length < 3) return [];
    const tokens = raw
      .split(/[\s,.;:!?'"()/\\-]+/)
      .map((tok) => tok.trim())
      .filter((tok) => tok.length >= 3);
    if (tokens.length === 0) return [];
    return GUIDE_FAQ_ITEMS.map((faq) => {
      const hay = `${faq.questionFr} ${faq.answerFr} ${faq.bulletsFr.join(' ')} ${faq.questionEn} ${faq.answerEn} ${faq.bulletsEn.join(' ')} ${faq.questionEs} ${faq.answerEs} ${faq.bulletsEs.join(' ')} ${faq.questionAr} ${faq.answerAr} ${faq.bulletsAr.join(' ')}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { faq, score };
    })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((entry) => entry.faq);
  }, [noteText]);

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = noteText.trim();
    if (!cleaned) return;
    const newNote: GuideDiscussionNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author: noteAuthor.trim() || (isGuideRtl ? 'فريق المتجر' : isGuideEn ? 'Shop team' : isGuideEs ? 'Equipo de tienda' : 'Équipe boutique'),
      category: noteCategory,
      text: cleaned,
      createdAt: new Date().toISOString(),
      resolved: false,
    };
    setNotes((prev) => [newNote, ...prev]);
    setNoteText('');
  };

  const toggleNoteResolved = (id: string) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, resolved: !n.resolved } : n))
    );
  };

  const deleteNote = (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  if (!isOpen) return null;

  const PrevIcon = isGuideRtl ? ChevronRight : ChevronLeft;
  const NextIcon = isGuideRtl ? ChevronLeft : ChevronRight;
  const totalPlates = flatPlates.length;
  const totalDiscussionCount = GUIDE_FAQ_ITEMS.length + notes.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1F16]/65 p-2 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.guideTitle}
      dir={isGuideRtl ? 'rtl' : 'ltr'}
    >
      <div className="flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-[#DCE7E0] bg-white shadow-2xl dark:border-[#1E3A2D] dark:bg-[#0B1611]">
        {/* Top Modal Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE7E0] bg-[#115E3B] px-4 py-3 text-white sm:px-6 dark:border-[#1E3A2D] dark:bg-[#0D3C27]">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white">
              <BookOpen className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold sm:text-lg">{t.guideTitle}</h2>
              <p className="truncate text-xs text-emerald-100">
                {isGuideRtl
                  ? '11 فصلاً · 36 شاشة مشروحة بالأسهم + فضاء الأسئلة والمناقشة'
                  : isGuideEn
                    ? '11 chapters · 36 annotated mobile screens + FAQ & Discussion'
                    : isGuideEs
                      ? '11 capítulos · 36 pantallas móviles anotadas + FAQ y Debate'
                      : '11 chapitres · 36 écrans mobiles annotés + Espace FAQ & Discussion'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Independent Guide Language Switcher */}
            <div
              className="flex items-center rounded-xl border border-white/25 bg-white/10 p-0.5 text-xs font-semibold"
              role="group"
              aria-label={isGuideRtl ? 'لغة الدليل' : isGuideEn ? 'Guide language' : isGuideEs ? 'Idioma de la guía' : 'Langue du guide'}
            >
              <button
                type="button"
                onClick={() => {
                  setGuideLang('fr');
                  setImgFailed(false);
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  guideLang === 'fr'
                    ? 'bg-white text-[#115E3B]'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                <span>FR</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuideLang('en');
                  setImgFailed(false);
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  guideLang === 'en'
                    ? 'bg-white text-[#115E3B]'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <span>EN</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuideLang('es');
                  setImgFailed(false);
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  guideLang === 'es'
                    ? 'bg-white text-[#115E3B]'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <span>ES</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuideLang('ar');
                  setImgFailed(false);
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  guideLang === 'ar'
                    ? 'bg-white text-[#115E3B]'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <span>العربية</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={isGuideRtl ? 'إغلاق' : isGuideEn ? 'Close' : isGuideEs ? 'Cerrar' : 'Fermer'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Sub-bar: Tabs + Offline PDF & Standalone HTML Downloads */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#DCE7E0] bg-[#F7FAF8] px-4 py-2.5 sm:px-6 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <div className="flex items-center gap-1 rounded-xl border border-[#DCE7E0] bg-white p-1 dark:border-[#1E3A2D] dark:bg-[#0B1611]">
            <button
              type="button"
              onClick={() => setActiveTab('manual')}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'manual'
                  ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                  : 'text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>
                {isGuideRtl
                  ? 'الدليل المصوّر (36 شاشة)'
                  : isGuideEn
                    ? 'Illustrated Manual (36 screens)'
                    : isGuideEs
                      ? 'Manual ilustrado (36 pantallas)'
                      : 'Manuel illustré (36 écrans)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('discussion')}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'discussion'
                  ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                  : 'text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>
                {isGuideRtl
                  ? 'فضاء الأسئلة والنقاش (FR / EN / ES / العربية)'
                  : isGuideEn
                    ? 'Discussion & FAQ (FR / EN / ES / العربية)'
                    : isGuideEs
                      ? 'Debate y FAQ (FR / EN / ES / العربية)'
                      : 'Espace Discussion & Questions (العربية / EN / ES / FR)'}
              </span>
              <span className="tabular-nums opacity-80">({totalDiscussionCount})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href={currentPdfHref}
              download={`guide-utilisateur-gestion-antiquites${isGuideRtl ? '-ar' : ''}.pdf`}
              className="flex items-center gap-1.5 rounded-xl border border-[#115E3B]/25 bg-white px-3 py-1.5 font-semibold text-[#115E3B] transition-colors hover:bg-[#ECF7F1] whitespace-nowrap shrink-0 dark:border-[#10B981]/30 dark:bg-[#0B1611] dark:text-[#34D399] dark:hover:bg-[#132B20]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {isGuideRtl
                  ? 'تحميل PDF (العربية)'
                  : isGuideEn
                    ? 'Download PDF (FR)'
                    : isGuideEs
                      ? 'Descargar PDF (FR)'
                      : 'Télécharger PDF (FR)'}
              </span>
            </a>

            <a
              href={currentHtmlHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 py-1.5 font-semibold text-[#0B1F16] transition-colors hover:bg-[#ECF7F1] whitespace-nowrap shrink-0 dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#F2F9F5] dark:hover:bg-[#132B20]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>
                {isGuideRtl
                  ? 'نسخة HTML مستقلة'
                  : isGuideEn
                    ? 'Standalone HTML'
                    : isGuideEs
                      ? 'HTML independiente'
                      : 'HTML autonome'}
              </span>
            </a>

            <a
              href={otherPdfHref}
              download={`guide-utilisateur-gestion-antiquites${isGuideRtl ? '' : '-ar'}.pdf`}
              className="flex items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 py-1.5 font-medium text-[#335947] transition-colors hover:bg-[#ECF7F1] whitespace-nowrap shrink-0 dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#9EC0AE] dark:hover:bg-[#132B23]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isGuideRtl ? 'PDF Français' : 'PDF العربية'}</span>
            </a>
          </div>
        </div>

        {/* Body */}
        {activeTab === 'manual' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
            {/* Desktop Sidebar (11 Chapters) */}
            <aside className="hidden w-64 shrink-0 flex-col gap-1 overflow-y-auto border-e border-[#DCE7E0] bg-[#F7FAF8] p-3 md:flex lg:w-72 dark:border-[#1E3A2D] dark:bg-[#09140F]">
              <p className="px-2 pb-1 text-xs font-bold text-[#335947] dark:text-[#9EC0AE]">
                {t.guideSectionsLabel}
              </p>
              {GUIDE_CHAPTERS.map((chap, idx) => {
                const isSelected = idx === activeChapterIdx;
                return (
                  <button
                    key={chap.id}
                    type="button"
                    onClick={() => {
                      setActiveChapterIdx(idx);
                      setActivePlateIdx(0);
                      setActiveStepNum(null);
                      setImgFailed(false);
                    }}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-start text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                        : 'text-[#0B1F16] hover:bg-[#ECF7F1] dark:text-[#F2F9F5] dark:hover:bg-[#132B20]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`tabular-nums flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                          isSelected
                            ? 'bg-white/20 text-white dark:bg-[#052E1C]/20 dark:text-[#052E1C]'
                            : 'bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]'
                        }`}
                      >
                        {chap.num}
                      </span>
                      <span className="truncate">
                        {isGuideRtl ? chap.navLabelAr : isGuideEn ? chap.navLabelEn : isGuideEs ? chap.navLabelEs : chap.navLabelFr}
                      </span>
                    </span>
                    <span
                      className={`tabular-nums shrink-0 text-[11px] ${
                        isSelected ? 'opacity-85' : 'text-[#335947] dark:text-[#9EC0AE]'
                      }`}
                    >
                      {chap.plates.length}
                    </span>
                  </button>
                );
              })}
            </aside>

            {/* Mobile Horizontal Chapters Strip */}
            <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 md:hidden dark:border-[#1E3A2D] dark:bg-[#09140F]">
              {GUIDE_CHAPTERS.map((chap, idx) => {
                const isSelected = idx === activeChapterIdx;
                return (
                  <button
                    key={chap.id}
                    type="button"
                    onClick={() => {
                      setActiveChapterIdx(idx);
                      setActivePlateIdx(0);
                      setActiveStepNum(null);
                      setImgFailed(false);
                    }}
                    className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                        : 'border-[#DCE7E0] bg-white text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]'
                    }`}
                  >
                    <span className="tabular-nums">{chap.num}.</span>
                    <span>{isGuideRtl ? chap.navLabelAr : isGuideEn ? chap.navLabelEn : isGuideEs ? chap.navLabelEs : chap.navLabelFr}</span>
                  </button>
                );
              })}
            </div>

            {/* Main Manual Viewport */}
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              {/* Chapter Header Card */}
              <div className="mb-5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 sm:p-5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                      {isGuideRtl
                        ? `الفصل ${currentChapter.num} من ${GUIDE_CHAPTERS.length}`
                        : isGuideEn
                          ? `Chapter ${currentChapter.num} of ${GUIDE_CHAPTERS.length}`
                          : isGuideEs
                            ? `Capítulo ${currentChapter.num} de ${GUIDE_CHAPTERS.length}`
                            : `Chapitre ${currentChapter.num} sur ${GUIDE_CHAPTERS.length}`}
                    </div>
                    <h3 className="mt-1 text-lg font-bold text-[#0B1F16] sm:text-xl dark:text-[#F2F9F5]">
                      {isGuideRtl ? currentChapter.titleAr : isGuideEn ? currentChapter.titleEn : isGuideEs ? currentChapter.titleEs : currentChapter.titleFr}
                    </h3>
                  </div>
                  <div className="tabular-nums rounded-xl border border-[#DCE7E0] bg-white px-3 py-1 text-xs font-bold text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#34D399]">
                    {globalIndex + 1} / {totalPlates}
                  </div>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-[#335947] sm:text-sm dark:text-[#9EC0AE]">
                  {isGuideRtl ? currentChapter.introAr : isGuideEn ? currentChapter.introEn : isGuideEs ? currentChapter.introEs : currentChapter.introFr}
                </p>

                <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(isGuideRtl
                    ? currentChapter.highlightsAr
                    : isGuideEn
                      ? currentChapter.highlightsEn
                      : isGuideEs
                        ? currentChapter.highlightsEs
                        : currentChapter.highlightsFr
                  ).map((hl, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#E2F1E9]"
                    >
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                      <span>{hl}</span>
                    </li>
                  ))}
                </ul>

                {/* Multi-plate sub-strip */}
                {currentChapter.plates.length > 1 && (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#DCE7E0] pt-3 dark:border-[#1E3A2D]">
                    {currentChapter.plates.map((plate, pIdx) => {
                      const active = pIdx === activePlateIdx;
                      return (
                        <button
                          key={plate.screenId}
                          type="button"
                          onClick={() => {
                            setActivePlateIdx(pIdx);
                            setActiveStepNum(null);
                            setImgFailed(false);
                          }}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                              : 'border-[#DCE7E0] bg-white text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
                          }`}
                        >
                          <span className="tabular-nums me-1">{pIdx + 1}.</span>
                          {isGuideRtl ? plate.titleAr : isGuideEn ? plate.titleEn : isGuideEs ? plate.titleEs : plate.titleFr}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Chapter 8 QR Warning Box */}
                {currentChapter.qrWarningBox && (
                  <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-100">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        {isGuideRtl
                          ? currentChapter.qrWarningBox.titleAr
                          : isGuideEn
                            ? currentChapter.qrWarningBox.titleEn
                            : isGuideEs
                              ? currentChapter.qrWarningBox.titleEs
                              : currentChapter.qrWarningBox.titleFr}
                      </span>
                    </div>
                    <ul className="mt-2 space-y-1 text-xs">
                      {(isGuideRtl
                        ? currentChapter.qrWarningBox.itemsAr
                        : isGuideEn
                          ? currentChapter.qrWarningBox.itemsEn
                          : isGuideEs
                            ? currentChapter.qrWarningBox.itemsEs
                            : currentChapter.qrWarningBox.itemsFr
                      ).map((item, idx) => (
                        <li key={idx} className="leading-relaxed">
                          • {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Current Plate Title & Hint */}
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h4 className="text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {isGuideRtl ? currentPlate.titleAr : isGuideEn ? currentPlate.titleEn : isGuideEs ? currentPlate.titleEs : currentPlate.titleFr}
                  </h4>
                  <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">
                    {isGuideRtl ? currentPlate.subtitleAr : isGuideEn ? currentPlate.subtitleEn : isGuideEs ? currentPlate.subtitleEs : currentPlate.subtitleFr}
                  </p>
                </div>
                <span className="text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                  {t.guideHighlightHint}
                </span>
              </div>

              {/* Split Annotated Stage with Curved Leader Arrows */}
              <div
                ref={splitContainerRef}
                className="relative grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_306px]"
              >
                {/* Dynamic Desktop Leader Arrows Overlay */}
                {leaderArrows.length > 0 && containerSize.w > 0 && (
                  <svg
                    viewBox={`0 0 ${containerSize.w} ${containerSize.h}`}
                    className="pointer-events-none absolute inset-0 z-10 hidden h-full w-full sm:block"
                    aria-hidden="true"
                  >
                    <defs>
                      {leaderArrows.map((arrow) => (
                        <marker
                          key={`mk-${arrow.stepNum}`}
                          id={`guide-arrow-head-${arrow.stepNum}`}
                          markerWidth="8"
                          markerHeight="8"
                          refX="6"
                          refY="4"
                          orient="auto"
                        >
                          <path d="M 0 1 L 7 4 L 0 7 z" fill={arrow.color} />
                        </marker>
                      ))}
                    </defs>
                    {leaderArrows.map((arrow) => (
                      <g
                        key={`arrow-${arrow.stepNum}`}
                        opacity={arrow.isActive ? 0.92 : 0.2}
                      >
                        <path
                          d={arrow.path}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth={arrow.isActive ? 4.5 : 3}
                          strokeLinecap="round"
                        />
                        <path
                          d={arrow.path}
                          fill="none"
                          stroke={arrow.color}
                          strokeWidth={arrow.isActive ? 2.2 : 1.5}
                          strokeDasharray={activeStepNum === arrow.stepNum ? undefined : '5 4'}
                          strokeLinecap="round"
                          markerEnd={`url(#guide-arrow-head-${arrow.stepNum})`}
                        />
                        <circle
                          cx={arrow.sx}
                          cy={arrow.sy}
                          r={3.5}
                          fill={arrow.color}
                          stroke="#FFFFFF"
                          strokeWidth={1.5}
                        />
                      </g>
                    ))}
                  </svg>
                )}

                {/* Step Cards Column */}
                <div className="order-2 space-y-3 lg:order-1">
                  {currentPlate.steps.map((step) => {
                    const color = GUIDE_COLORS[(step.num - 1) % GUIDE_COLORS.length];
                    const isFocused = activeStepNum === step.num;
                    const isDimmed = activeStepNum !== null && !isFocused;
                    const zoom = (isGuideRtl && step.zoomAr) || step.zoom;

                    return (
                      <button
                        key={step.num}
                        type="button"
                        data-guide-card={step.num}
                        onClick={() =>
                          setActiveStepNum((prev) => (prev === step.num ? null : step.num))
                        }
                        className={`w-full rounded-2xl border p-3.5 text-start transition-all duration-150 ${
                          isFocused
                            ? 'border-[#115E3B] bg-[#ECF7F1]/75 shadow-sm dark:border-[#34D399] dark:bg-[#132B20]'
                            : 'border-[#DCE7E0] bg-white hover:border-[#115E3B]/45 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:hover:border-[#34D399]/40'
                        } ${isDimmed ? 'opacity-60' : 'opacity-100'}`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className="tabular-nums flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white shadow-xs"
                            style={{ backgroundColor: color }}
                          >
                            {step.num}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <h5 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                                {isGuideRtl ? step.titleAr : isGuideEn ? step.titleEn : isGuideEs ? step.titleEs : step.titleFr}
                              </h5>
                              <span className="tabular-nums shrink-0 text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                                {t.guideStepLabel} {step.num}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                              {isGuideRtl ? step.textAr : isGuideEn ? step.textEn : isGuideEs ? step.textEs : step.textFr}
                            </p>

                            {/* CSS-free SVG Zoom Loupe */}
                            {zoom && !imgFailed && (
                              <div className="mt-2.5 overflow-hidden rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] dark:border-[#1E3A2D] dark:bg-[#0B1611]">
                                <svg
                                  viewBox={`${zoom.x} ${zoom.y} ${zoom.w} ${zoom.h}`}
                                  className="h-24 w-full object-cover"
                                  preserveAspectRatio="xMidYMid slice"
                                  aria-label={isGuideRtl ? zoom.captionAr : isGuideEn ? zoom.captionEn : isGuideEs ? zoom.captionEs : zoom.captionFr}
                                >
                                  <image
                                    href={screenSrc}
                                    x="0"
                                    y="0"
                                    width="390"
                                    height="844"
                                    preserveAspectRatio="none"
                                  />
                                </svg>
                                <div className="border-t border-[#DCE7E0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]">
                                  {isGuideRtl ? zoom.captionAr : isGuideEn ? zoom.captionEn : isGuideEs ? zoom.captionEs : zoom.captionFr}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Sticky Mobile Screen Mockup (390 × 844) */}
                <div className="order-1 mx-auto w-full max-w-[306px] lg:order-2 lg:sticky lg:top-2">
                  <div className="relative aspect-[390/844] w-full overflow-hidden rounded-[28px] border-4 border-[#0B1F16] bg-[#0B1F16] shadow-xl dark:border-[#244A38]">
                    {!imgFailed ? (
                      <img
                        src={screenSrc}
                        alt={isGuideRtl ? currentPlate.titleAr : isGuideEn ? currentPlate.titleEn : isGuideEs ? currentPlate.titleEs : currentPlate.titleFr}
                        onLoad={recomputeArrows}
                        onError={() => setImgFailed(true)}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-[#0F2119] p-6 text-center text-white">
                        <BookOpen className="mb-3 h-10 w-10 text-[#34D399]" />
                        <p className="text-sm font-bold">
                          {isGuideRtl ? currentPlate.titleAr : isGuideEn ? currentPlate.titleEn : isGuideEs ? currentPlate.titleEs : currentPlate.titleFr}
                        </p>
                        <p className="mt-1 text-xs text-[#9EC0AE]">
                          {currentPlate.screenId}.webp
                        </p>
                      </div>
                    )}

                    {/* Annotated SVG Overlay */}
                    <svg
                      viewBox="0 0 390 844"
                      className="pointer-events-none absolute inset-0 h-full w-full"
                      aria-hidden="true"
                    >
                      {currentPlate.steps.map((step) => {
                        const rect = (isGuideRtl && step.rectAr) || step.rect;
                        const color = GUIDE_COLORS[(step.num - 1) % GUIDE_COLORS.length];
                        const isFocused = activeStepNum === null || activeStepNum === step.num;
                        const badgeCx = isGuideRtl ? rect.x + rect.w - 13 : rect.x + 13;
                        const badgeCy = rect.y + 13;

                        return (
                          <g
                            key={step.num}
                            opacity={isFocused ? 1 : 0.25}
                            className="pointer-events-auto cursor-pointer"
                            onClick={() =>
                              setActiveStepNum((prev) =>
                                prev === step.num ? null : step.num
                              )
                            }
                          >
                            {/* Outer white halo */}
                            <rect
                              x={rect.x}
                              y={rect.y}
                              width={rect.w}
                              height={rect.h}
                              rx={12}
                              fill="none"
                              stroke="#FFFFFF"
                              strokeWidth={5}
                              strokeOpacity={0.92}
                            />
                            {/* Inner colored contour */}
                            <rect
                              data-guide-anchor={step.num}
                              x={rect.x}
                              y={rect.y}
                              width={rect.w}
                              height={rect.h}
                              rx={12}
                              fill={color}
                              fillOpacity={activeStepNum === step.num ? 0.16 : 0.06}
                              stroke={color}
                              strokeWidth={activeStepNum === step.num ? 3 : 2.2}
                            />
                            {/* Clickable Number Badge */}
                            <circle cx={badgeCx} cy={badgeCy} r={14} fill="#FFFFFF" />
                            <circle cx={badgeCx} cy={badgeCy} r={11.5} fill={color} />
                            <text
                              x={badgeCx}
                              y={badgeCy + 4}
                              textAnchor="middle"
                              fontSize="11.5"
                              fontWeight="800"
                              fill="#FFFFFF"
                            >
                              {step.num}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Discussion & FAQ Tab */
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mx-auto max-w-4xl space-y-6">
              {/* Search & Category Filter */}
              <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[#335947] dark:text-[#9EC0AE]" />
                  <input
                    type="search"
                    value={faqSearch}
                    onChange={(e) => setFaqSearch(e.target.value)}
                    placeholder={
                      isGuideRtl
                        ? 'ابحث في الأسئلة الشائعة (QR، الصندوق، المزامنة، الترخيص...)'
                        : isGuideEn
                          ? 'Search the FAQ (QR, POS, sync, license...)'
                          : isGuideEs
                            ? 'Buscar en la FAQ (QR, caja, sincronización, licencia...)'
                            : 'Rechercher dans la FAQ (QR, caisse, synchronisation, licence...)'
                    }
                    className="w-full rounded-xl border border-[#DCE7E0] bg-white py-2.5 pe-4 ps-10 text-sm text-[#0B1F16] placeholder-[#64748B] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#F2F9F5]"
                  />
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(Object.keys(CATEGORY_LABELS) as GuideFaqCategoryFilter[]).map((cat) => {
                    const active = faqCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setFaqCategory(cat)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                            : 'border-[#DCE7E0] bg-white text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
                        }`}
                      >
                        {isGuideRtl ? CATEGORY_LABELS[cat].ar : isGuideEn ? CATEGORY_LABELS[cat].en : isGuideEs ? CATEGORY_LABELS[cat].es : CATEGORY_LABELS[cat].fr}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* FAQ Cards */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {isGuideRtl
                    ? `الأسئلة الشائعة (${filteredFaqs.length})`
                    : isGuideEn
                      ? `Frequently Asked Questions (${filteredFaqs.length})`
                      : isGuideEs
                        ? `Preguntas frecuentes (${filteredFaqs.length})`
                        : `Questions fréquentes (${filteredFaqs.length})`}
                </h3>

                {filteredFaqs.length === 0 ? (
                  <div className="rounded-2xl border border-[#DCE7E0] bg-white p-6 text-center text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]">
                    {isGuideRtl
                      ? 'لا توجد نتائج مطابقة لبحثك. يمكنك طرح سؤالك أدناه في ملاحظات الفريق.'
                      : isGuideEn
                        ? 'No FAQ matches your search. Post your question in the team notes below.'
                        : isGuideEs
                          ? 'No hay preguntas que coincidan con tu búsqueda. Publica tu pregunta en las notas del equipo abajo.'
                          : 'Aucune question FAQ ne correspond à cette recherche. Posez votre question dans les notes ci-dessous.'}
                  </div>
                ) : (
                  filteredFaqs.map((faq) => (
                    <article
                      key={faq.id}
                      className="rounded-2xl border border-[#DCE7E0] bg-white p-4 dark:border-[#1E3A2D] dark:bg-[#0F2119]"
                    >
                      <div className="text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                        <span>
                          {isGuideRtl
                            ? CATEGORY_LABELS[faq.category].ar
                            : isGuideEn
                              ? CATEGORY_LABELS[faq.category].en
                              : isGuideEs
                                ? CATEGORY_LABELS[faq.category].es
                                : CATEGORY_LABELS[faq.category].fr}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {isGuideRtl
                            ? 'إجابة موثّقة'
                            : isGuideEn
                              ? 'Official answer'
                              : isGuideEs
                                ? 'Respuesta oficial'
                                : 'Réponse officielle'}
                        </span>
                      </div>
                      <h4 className="mt-1 text-sm font-bold text-[#115E3B] dark:text-[#34D399]">
                        {isGuideRtl ? faq.questionAr : isGuideEn ? faq.questionEn : isGuideEs ? faq.questionEs : faq.questionFr}
                      </h4>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#0B1F16] sm:text-sm dark:text-[#E2F1E9]">
                        {isGuideRtl ? faq.answerAr : isGuideEn ? faq.answerEn : isGuideEs ? faq.answerEs : faq.answerFr}
                      </p>
                      {(isGuideRtl ? faq.bulletsAr : isGuideEn ? faq.bulletsEn : isGuideEs ? faq.bulletsEs : faq.bulletsFr).length > 0 && (
                        <ul className="mt-2 space-y-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                          {(isGuideRtl ? faq.bulletsAr : isGuideEn ? faq.bulletsEn : isGuideEs ? faq.bulletsEs : faq.bulletsFr).map((b, bIdx) => (
                            <li key={bIdx} className="leading-relaxed">
                              • {b}
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {faq.linkedChapterId && (
                          <button
                            type="button"
                            onClick={() =>
                              jumpToPlate(faq.linkedChapterId, faq.linkedPlateId)
                            }
                            className="flex items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-1.5 text-xs font-semibold text-[#115E3B] transition-colors hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#34D399] dark:hover:bg-[#132B20]"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>
                              {isGuideRtl
                                ? 'عرض الشاشة المشروحة'
                                : isGuideEn
                                  ? 'View illustrated screen'
                                  : isGuideEs
                                    ? 'Ver pantalla ilustrada'
                                    : "Voir l'écran illustré"}
                            </span>
                          </button>
                        )}
                        {faq.quickAction && onQuickAction && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onQuickAction(faq.quickAction!);
                            }}
                            className="flex items-center gap-1.5 rounded-xl bg-[#115E3B] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>
                              {isGuideRtl
                                ? 'جرّب الآن'
                                : isGuideEn
                                  ? 'Try now'
                                  : isGuideEs
                                    ? 'Probar ahora'
                                    : 'Essayer'}
                            </span>
                          </button>
                        )}
                      </div>
                    </article>
                  ))
                )}
              </div>

              {/* Team Questions & Local Notes */}
              <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 sm:p-5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  <MessageSquarePlus className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                  <span>
                    {isGuideRtl
                      ? 'أسئلة وملاحظات الفريق (محفوظة محلياً)'
                      : isGuideEn
                        ? 'Team Questions & Notes (saved locally)'
                        : isGuideEs
                          ? 'Preguntas y notas del equipo (guardadas localmente)'
                          : "Questions & Notes d'équipe (sauvegardées localement)"}
                  </span>
                </h3>

                <form onSubmit={handleAddNote} className="mt-3 space-y-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={noteAuthor}
                      onChange={(e) => setNoteAuthor(e.target.value)}
                      placeholder={
                        isGuideRtl
                          ? 'الاسم أو البائع (اختياري)'
                          : isGuideEn
                            ? 'Name / Seller (optional)'
                            : isGuideEs
                              ? 'Nombre / Vendedor (opcional)'
                              : 'Nom / Vendeur (optionnel)'
                      }
                      className="rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#F2F9F5]"
                    />
                    <select
                      value={noteCategory}
                      onChange={(e) =>
                        setNoteCategory(e.target.value as GuideFaqItem['category'])
                      }
                      className="rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#F2F9F5]"
                    >
                      {(Object.keys(CATEGORY_LABELS) as GuideFaqCategoryFilter[])
                        .filter((c): c is GuideFaqItem['category'] => c !== 'all')
                        .map((c) => (
                          <option key={c} value={c}>
                            {isGuideRtl ? CATEGORY_LABELS[c].ar : isGuideEn ? CATEGORY_LABELS[c].en : isGuideEs ? CATEGORY_LABELS[c].es : CATEGORY_LABELS[c].fr}
                          </option>
                        ))}
                    </select>
                  </div>

                  <textarea
                    rows={3}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder={
                      isGuideRtl
                        ? 'اكتب سؤالاً أو ملاحظة حول الاستخدام للفريق...'
                        : isGuideEn
                          ? 'Write a question, internal procedure, or note for your team...'
                          : isGuideEs
                            ? 'Escriba una pregunta, procedimiento interno o nota para su equipo...'
                            : 'Écrivez une question, procédure interne ou remarque pour votre équipe...'
                    }
                    className="w-full rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#F2F9F5]"
                  />

                  {/* Live FAQ Suggestions */}
                  {suggestedFaqsForNote.length > 0 && (
                    <div className="rounded-xl border border-[#115E3B]/25 bg-white p-3 dark:border-[#10B981]/30 dark:bg-[#0B1611]">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          {isGuideRtl
                            ? 'إجابات مقترحة في الدليل:'
                            : isGuideEn
                              ? 'Suggested answers in the guide:'
                              : isGuideEs
                                ? 'Respuestas sugeridas en la guía:'
                                : 'Réponses suggérées dans le guide :'}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {suggestedFaqsForNote.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() =>
                              s.linkedChapterId &&
                              jumpToPlate(s.linkedChapterId, s.linkedPlateId)
                            }
                            className="block w-full rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 py-1.5 text-start text-xs font-medium text-[#0B1F16] transition-colors hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                          >
                            {isGuideRtl ? s.questionAr : isGuideEn ? s.questionEn : isGuideEs ? s.questionEs : s.questionFr}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={!noteText.trim()}
                    className="rounded-xl bg-[#115E3B] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0D4A2E] disabled:opacity-50 dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    {isGuideRtl
                      ? 'حفظ السؤال / الملاحظة'
                      : isGuideEn
                        ? 'Save question / note'
                        : isGuideEs
                          ? 'Guardar pregunta / nota'
                          : 'Enregistrer la question / note'}
                  </button>
                </form>

                {/* Saved Notes List */}
                <div className="mt-4 space-y-2.5">
                  {notes.length === 0 ? (
                    <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">
                      {isGuideRtl
                        ? 'لا توجد ملاحظات مسجلة بعد. أضف أول سؤال لفريقك أعلاه.'
                        : isGuideEn
                          ? 'No team notes saved yet.'
                          : isGuideEs
                            ? 'Aún no hay notas del equipo guardadas.'
                            : "Aucune note d'équipe enregistrée pour le moment."}
                    </p>
                  ) : (
                    notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#0B1611]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#335947] dark:text-[#9EC0AE]">
                          <div>
                            <span className="font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                              {n.author}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {isGuideRtl
                                ? CATEGORY_LABELS[n.category].ar
                                : isGuideEn
                                  ? CATEGORY_LABELS[n.category].en
                                  : isGuideEs
                                    ? CATEGORY_LABELS[n.category].es
                                    : CATEGORY_LABELS[n.category].fr}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span className="tabular-nums">
                              {new Date(n.createdAt).toLocaleDateString(
                                isGuideRtl ? 'ar-MA' : isGuideEn ? 'en-US' : isGuideEs ? 'es-ES' : 'fr-FR'
                              )}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleNoteResolved(n.id)}
                              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                n.resolved
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]'
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>
                                {n.resolved
                                  ? isGuideRtl
                                    ? 'تمت الإجابة'
                                    : isGuideEn
                                      ? 'Resolved'
                                      : isGuideEs
                                        ? 'Resuelto'
                                        : 'Résolu'
                                  : isGuideRtl
                                    ? 'تحديد كمُجاب'
                                    : isGuideEn
                                      ? 'Mark resolved'
                                      : isGuideEs
                                        ? 'Marcar como resuelto'
                                        : 'Marquer résolu'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteNote(n.id)}
                              aria-label={isGuideRtl ? 'حذف' : isGuideEn ? 'Delete' : isGuideEs ? 'Eliminar' : 'Supprimer'}
                              className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#0B1F16] sm:text-sm dark:text-[#E2F1E9]">
                          {n.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE7E0] bg-[#F7FAF8] px-4 py-3 sm:px-6 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <div className="flex items-center gap-2">
            {activeTab === 'manual' && (
              <>
                <button
                  type="button"
                  onClick={goPrevPlate}
                  disabled={globalIndex === 0}
                  className="flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#0B1F16] transition-colors hover:bg-[#ECF7F1] disabled:opacity-45 dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#F2F9F5]"
                >
                  <PrevIcon className="h-4 w-4" />
                  <span>{t.guidePrevSection}</span>
                </button>
                <button
                  type="button"
                  onClick={goNextPlate}
                  disabled={globalIndex >= totalPlates - 1}
                  className="flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#0B1F16] transition-colors hover:bg-[#ECF7F1] disabled:opacity-45 dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#F2F9F5]"
                >
                  <span>{t.guideNextSection}</span>
                  <NextIcon className="h-4 w-4" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {activeTab === 'manual' && currentPlate.quickAction && onQuickAction && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onQuickAction(currentPlate.quickAction!);
                }}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white transition-colors hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t.guideTryAction}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[40px] items-center rounded-xl border border-[#DCE7E0] bg-white px-4 text-xs font-semibold text-[#335947] transition-colors hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0B1611] dark:text-[#9EC0AE]"
            >
              {isGuideRtl ? 'إغلاق' : isGuideEn ? 'Close' : isGuideEs ? 'Cerrar' : 'Fermer'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
