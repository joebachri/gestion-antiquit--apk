export interface GuideRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GuideZoom {
  x: number;
  y: number;
  w: number;
  h: number;
  captionFr: string;
  captionAr: string;
}

export type GuideQuickAction =
  | 'add-product'
  | 'open-settings'
  | 'open-calculator'
  | 'open-qr-scanner'
  | 'open-caisse'
  | 'open-reports';

export interface GuideAnnotatedStep {
  num: number;
  titleFr: string;
  titleAr: string;
  textFr: string;
  textAr: string;
  rect: GuideRect;
  rectAr?: GuideRect;
  zoom?: GuideZoom;
  zoomAr?: GuideZoom;
}

export interface GuideAnnotatedPlate {
  screenId: string;
  titleFr: string;
  titleAr: string;
  subtitleFr: string;
  subtitleAr: string;
  quickAction?: GuideQuickAction;
  steps: GuideAnnotatedStep[];
}

export interface GuideWarningBox {
  titleFr: string;
  titleAr: string;
  itemsFr: string[];
  itemsAr: string[];
}

export interface GuideChapter {
  id: string;
  num: number;
  navLabelFr: string;
  navLabelAr: string;
  titleFr: string;
  titleAr: string;
  introFr: string;
  introAr: string;
  highlightsFr: string[];
  highlightsAr: string[];
  qrWarningBox?: GuideWarningBox;
  plates: GuideAnnotatedPlate[];
}

export interface GuideFaqItem {
  id: string;
  category: 'qr' | 'inventory' | 'caisse' | 'sync' | 'security' | 'general';
  questionFr: string;
  questionAr: string;
  answerFr: string;
  answerAr: string;
  bulletsFr: string[];
  bulletsAr: string[];
  linkedChapterId: string;
  linkedPlateId: string;
  quickAction?: GuideQuickAction;
}

export const GUIDE_COLORS = [
  '#059669',
  '#D97706',
  '#2563EB',
  '#DC2626',
  '#7C3AED',
  '#0D9488',
  '#B45309',
] as const;

export const GUIDE_CHAPTERS: GuideChapter[] = [
  {
    id: 'chap-1',
    num: 1,
    navLabelFr: 'Découverte & Connexion',
    navLabelAr: 'البدء وتسجيل الدخول',
    titleFr: 'Découverte, Connexion & Installation',
    titleAr: 'البدء وتسجيل الدخول والتثبيت',
    introFr:
      'Démarrez votre boutique en toute sécurité : sélectionnez votre session utilisateur, récupérez un accès oublié, naviguez sur l’écran d’accueil à 16 tuiles et installez l’application sur iPhone, Android ou PC.',
    introAr:
      'ابدأ تشغيل متجرك بأمان: اختر جلسة المستخدم، واسترجع كلمة المرور عند نسيانها، وتنقّل عبر الشاشة الرئيسية، وثبّت التطبيق على الهاتف أو الحاسوب.',
    highlightsFr: [
      'Connexion multi-utilisateurs par succursale avec verrouillage Admin',
      'Récupération autonome par question secrète ou clé maître',
      'Écran d’accueil bilingue FR / العربية avec 16 modules rapides',
      'Installation hors-ligne sur Safari iOS (PWA), Android APK et Windows/Mac',
    ],
    highlightsAr: [
      'تسجيل دخول متعدد المستخدمين حسب الفرع مع قفل المدير',
      'استعادة ذاتية عبر سؤال الأمان أو رمز الاسترداد الخاص بالبائع',
      'شاشة رئيسية ثنائية اللغة تضم 16 بوابة وصول سريع',
      'تثبيت يعمل بدون إنترنت على آيفون وأندرويد والويندوز والماك',
    ],
    plates: [
      {
        screenId: '01-login',
        titleFr: 'Écran de connexion session & boutique',
        titleAr: 'شاشة تسجيل الدخول للجلسة والمتجر',
        subtitleFr: 'Identifiez l’utilisateur actif ou déverrouillez l’accès Administrateur.',
        subtitleAr: 'حدّد المستخدم النشط أو افتح صلاحيات المدير العام.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'En-tête boutique & langue',
            titleAr: 'شعار المتجر واللغة',
            textFr: 'Affiche le nom de votre boutique et le sélecteur instantané Français / العربية.',
            textAr: 'يعرض اسم متجرك وشعاره مع زر التبديل الفوري بين العربية والفرنسية.',
            rect: { x: 24, y: 74, w: 342, h: 92 },
          },
          {
            num: 2,
            titleFr: 'Sélection utilisateur & mot de passe',
            titleAr: 'اختيار الحساب وكلمة المرور',
            textFr: 'Choisissez le compte vendeur ou gestionnaire puis saisissez son mot de passe personnel.',
            textAr: 'اختر حساب الموظف أو المدير وأدخل كلمة المرور الخاصة بالجلسة.',
            rect: { x: 24, y: 210, w: 342, h: 214 },
            zoom: {
              x: 20,
              y: 206,
              w: 350,
              h: 136,
              captionFr: 'Sélecteur de session et champ mot de passe sécurisé',
              captionAr: 'قائمة اختيار الحساب وحقل كلمة المرور الآمن',
            },
          },
          {
            num: 3,
            titleFr: 'Bouton Se connecter',
            titleAr: 'زر الدخول للجلسة',
            textFr: 'Valide la session selon les droits attribués à l’utilisateur (inventaire, caisse, rapports).',
            textAr: 'يؤكد الدخول ويطبّق صلاحيات المستخدم المحددة تلقائياً.',
            rect: { x: 24, y: 454, w: 342, h: 58 },
          },
          {
            num: 4,
            titleFr: 'Lien Mot de passe oublié',
            titleAr: 'استعادة كلمة المرور',
            textFr: 'Ouvre la procédure de récupération locale si vous avez perdu le mot de passe Admin.',
            textAr: 'يفتح نافذة استرجاع الوصول في حال نسيان كلمة مرور المدير.',
            rect: { x: 64, y: 540, w: 262, h: 42 },
          },
        ],
      },
      {
        screenId: '02-login-recovery',
        titleFr: 'Récupération d’accès Administrateur',
        titleAr: 'استعادة وصول المدير العام',
        subtitleFr: 'Débloquez l’accès grâce à la question secrète, clé de secours ou code vendeur.',
        subtitleAr: 'فك القفل عبر سؤال الأمان أو مفتاح الطوارئ أو رمز التحدي من البائع.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Question de sécurité locale',
            titleAr: 'سؤال الأمان المحلي',
            textFr: 'Répondez exactement à la question définie lors de la création du mot de passe Admin.',
            textAr: 'أجب عن سؤال الأمان الذي أعددته عند تفعيل حماية المدير.',
            rect: { x: 24, y: 184, w: 342, h: 152 },
          },
          {
            num: 2,
            titleFr: 'Clé de récupération hors-ligne',
            titleAr: 'مفتاح الاسترجاع الاحتياطي',
            textFr: 'Collez votre clé GAREC-... enregistrée lors de la configuration initiale.',
            textAr: 'ألصق مفتاح الطوارئ المحفوظ مسبقاً لإعادة تعيين كلمة المرور فوراً.',
            rect: { x: 24, y: 364, w: 342, h: 128 },
          },
          {
            num: 3,
            titleFr: 'Défi signé Ed25519 (Vendeur)',
            titleAr: 'رمز التحدي الموقّع من البائع',
            textFr: 'En dernier recours, transmettez le défi affiché au support vendeur pour recevoir un code unique.',
            textAr: 'عند الضرورة، أرسل رمز التحدي للدعم لاستلام كود فك القفل الفوري.',
            rect: { x: 24, y: 520, w: 342, h: 146 },
            zoom: {
              x: 20,
              y: 516,
              w: 350,
              h: 140,
              captionFr: 'Code défi d’urgence & validation',
              captionAr: 'رمز التحدي وتأكيد الاستعادة',
            },
          },
        ],
      },
      {
        screenId: '03-home',
        titleFr: 'Accueil lanceur & modules rapides',
        titleAr: 'الشاشة الرئيسية وبوابات الوصول السريع',
        subtitleFr: 'Accédez en un toucher à chaque module de votre boutique.',
        subtitleAr: 'انتقل بلمسة واحدة إلى المخزون والكاشير والفواتير والعملاء والدليل.',
        steps: [
          {
            num: 1,
            titleFr: 'Barre supérieure & statut',
            titleAr: 'الشريط العلوي وحالة المزامنة',
            textFr: 'Affiche le logo GA, votre enseigne, le statut Licence/Sync et l’utilisateur actif.',
            textAr: 'يعرض شعار GA وشعار متجرك وحالة الترخيص والمزامنة والمستخدم الحالي.',
            rect: { x: 16, y: 54, w: 358, h: 66 },
          },
          {
            num: 2,
            titleFr: 'Tuiles Inventaire, Ajout & Caisse POS',
            titleAr: 'أيقونات المخزون وإضافة قطعة والكاشير',
            textFr: 'Les actions quotidiennes les plus utilisées : stock, prise de photo et vente rapide.',
            textAr: 'أكثر المهام استخداماً: عرض المخزون، إضافة تحفة بالصور، وفتح نقطة البيع.',
            rect: { x: 18, y: 150, w: 354, h: 148 },
          },
          {
            num: 3,
            titleFr: 'Factures, Portefeuille, Expéditions & QR',
            titleAr: 'الفواتير والمحفظة والشحن ورمز QR',
            textFr: 'Suivi BL/Factures, chèques/effets à encaisser, livraisons et scanner QR.',
            textAr: 'إدارة بونات التسليم والشيكات والشحنات وماسح رمز QR.',
            rect: { x: 18, y: 314, w: 354, h: 148 },
          },
          {
            num: 4,
            titleFr: 'Clients, Fournisseurs, Rapports & Guide',
            titleAr: 'العملاء والموردون والتقارير والدليل',
            textFr: 'Inclut la tuile Guide (11 chapitres FR/AR), Sync Cloud, Téléchargements et Paramètres.',
            textAr: 'يشمل بوابة الدليل المصوّر والمزامنة السحابية والتنزيلات والإعدادات.',
            rect: { x: 18, y: 478, w: 354, h: 274 },
            zoom: {
              x: 132,
              y: 616,
              w: 126,
              h: 134,
              captionFr: 'Tuile Guide illustré toujours accessible',
              captionAr: 'بوابة دليل الاستخدام المصور والنقاش',
            },
          },
        ],
      },
      {
        screenId: '04-install-pwa',
        titleFr: 'Installer l’app sur iPhone, Android & PC',
        titleAr: 'تثبيت التطبيق على آيفون وأندرويد والحاسوب',
        subtitleFr: 'Téléchargez le bon installateur ou ajoutez la PWA à l’écran d’accueil.',
        subtitleAr: 'حمّل ملف التثبيت المناسب لجهازك أو ثبّت تطبيق الويب على الشاشة الرئيسية.',
        steps: [
          {
            num: 1,
            titleFr: 'Appareil détecté & lien direct',
            titleAr: 'التعرف التلقائي على الجهاز',
            textFr: 'Met automatiquement en avant le téléchargement adapté à votre appareil actuel.',
            textAr: 'يعرض تلقائياً رابط التحميل المناسب لنوع جهازك الحالي.',
            rect: { x: 20, y: 130, w: 350, h: 162 },
          },
          {
            num: 2,
            titleFr: 'Option iPhone : Safari ou .mobileconfig',
            titleAr: 'تثبيت آيفون عبر Safari أو الملف التعريفي',
            textFr: 'Dans Safari touchez Partager > Sur l’écran d’accueil, ou installez le profil .mobileconfig.',
            textAr: 'من متصفح Safari اختر مشاركة ثم «إضافة إلى الشاشة الرئيسية» أو ثبّت ملف التعريف.',
            rect: { x: 20, y: 314, w: 350, h: 196 },
            zoom: {
              x: 20,
              y: 314,
              w: 350,
              h: 124,
              captionFr: 'Bouton Safari PWA et profil iOS signé',
              captionAr: 'رابط تطبيق الويب وملف التثبيت المباشر للآيفون',
            },
          },
          {
            num: 3,
            titleFr: 'Partager par QR Code multi-appareils',
            titleAr: 'مشاركة رابط التثبيت عبر QR',
            textFr: 'Affichez le QR pour installer l’application sur les autres téléphones et PC du magasin.',
            textAr: 'اعرض رمز QR لتثبيت التطبيق بسرعة على هواتف وحواسيب فريق العمل.',
            rect: { x: 20, y: 534, w: 350, h: 184 },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-2',
    num: 2,
    navLabelFr: 'Paramètres & Sync',
    navLabelAr: 'الإعدادات والمزامنة',
    titleFr: 'Paramètres, Sync Multi-Appareils & Licence',
    titleAr: 'الإعدادات والمزامنة والترخيص',
    introFr:
      'Personnalisez votre enseigne, configurez vos sauvegardes ZIP, synchronisez vos appareils sans perte de données via GitHub chiffré ou Wi-Fi LAN, gérez succursales/utilisateurs et activez votre licence.',
    introAr:
      'خصّص متجرك، اضبط النسخ الاحتياطي ZIP، زامن أجهزتك بدون فقدان البيانات عبر السحابة أو شبكة Wi-Fi المحلية، وأدر الفروع والمستخدمين والترخيص.',
    highlightsFr: [
      'Logo personnalisé, devise (MAD, EUR, USD...) et mentions légales (RC, ICE)',
      'Mises à jour en ligne + sauvegarde ZIP automatique toutes les 24h',
      'Centre de synchronisation bidirectionnelle chiffrée (AES-GCM) & Wi-Fi LAN',
      'Gestion des succursales, comptes vendeurs et clé de licence hybride',
    ],
    highlightsAr: [
      'الشعار المخصص والعملة والبيانات القانونية للفواتير (RC, ICE)',
      'التحديثات عبر الإنترنت والنسخ الاحتياطي التلقائي بصيغة ZIP',
      'مزامنة مشفرة ثنائية الاتجاه عبر السحابة أو Wi-Fi المحلي بالمتجر',
      'إدارة الفروع وصلاحيات الموظفين وتفعيل الترخيص',
    ],
    plates: [
      {
        screenId: '05-settings-general-top',
        titleFr: 'Paramètres généraux (En-tête & Actions)',
        titleAr: 'الإعدادات العامة (اللغة والنسخ والتحديثات)',
        subtitleFr: 'Accès rapide au Guide, langue, thème sombre, sauvegarde ZIP et mise à jour.',
        subtitleAr: 'وصول سريع للدليل، اللغة، الوضع الداكن، النسخ الاحتياطي والتحقق من التحديث.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Onglets des Paramètres',
            titleAr: 'تبويبات الإعدادات الخمسة',
            textFr: 'Basculez entre Boutique, Succursales, Utilisateurs, Sécurité et Sync.',
            textAr: 'تنقّل بين المتجر، الفروع، المستخدمين، الأمان، والمزامنة.',
            rect: { x: 18, y: 110, w: 354, h: 74 },
          },
          {
            num: 2,
            titleFr: 'Raccourcis Guide, Langue & Thème',
            titleAr: 'أزرار الدليل واللغة والمظهر الداكن',
            textFr: 'Changez instantanément de langue (FR/AR) ou activez le thème nuit.',
            textAr: 'بدّل اللغة أو الوضع الداكن أو افتح الدليل من هنا.',
            rect: { x: 18, y: 204, w: 354, h: 92 },
          },
          {
            num: 3,
            titleFr: 'Sauvegarde & Restauration ZIP',
            titleAr: 'النسخ الاحتياطي والاسترجاع ZIP',
            textFr: 'Exportez tout le magasin (photos comprises) ou planifiez une sauvegarde auto à 23h00.',
            textAr: 'صدّر نسخة شاملة مع الصور أو فعّل النسخ التلقائي اليومي.',
            rect: { x: 18, y: 316, w: 354, h: 204 },
            zoom: {
              x: 20,
              y: 316,
              w: 350,
              h: 118,
              captionFr: 'Télécharger ZIP complet ou Importer une archive',
              captionAr: 'تنزيل أرشيف ZIP شامل أو استيراده لاستعادة البيانات',
            },
          },
          {
            num: 4,
            titleFr: 'Carte Mises à jour en ligne',
            titleAr: 'التحقق من التحديثات عبر الإنترنت',
            textFr: 'Affiche la version actuelle et vérifie si une nouvelle version est prête.',
            textAr: 'يعرض رقم الإصدار الحالي ويفحص وجود تحديثات جديدة.',
            rect: { x: 18, y: 540, w: 354, h: 132 },
          },
        ],
      },
      {
        screenId: '06-settings-general-bottom',
        titleFr: 'Identité boutique, Imprimante & Scanner',
        titleAr: 'هوية المتجر والطابعة والماسح الضوئي',
        subtitleFr: 'Configurez votre URL publique QR, vos identifiants fiscaux et périphériques.',
        subtitleAr: 'أدخل الرابط العام لـ QR ومعلومات الفاتورة وإعدادات الطابعة الحرارية والماسح.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Logo, Nom, Devise & WhatsApp',
            titleAr: 'الشعار واسم المتجر والعملة وواتساب',
            textFr: 'Définissez le nom affiché sur les reçus, la devise et le numéro WhatsApp client.',
            textAr: 'يظهر في رأس الفواتير وبطاقة العميل الرقمية مع زر واتساب.',
            rect: { x: 18, y: 96, w: 354, h: 174 },
          },
          {
            num: 2,
            titleFr: 'URL publique pour codes QR',
            titleAr: 'الرابط العام لرموز QR',
            textFr: 'Indispensable pour que vos clients ouvrent la fiche en ligne avec leur téléphone.',
            textAr: 'ضروري لتمكين الزبون من فتح بطاقة المنتج عند مسح رمز QR.',
            rect: { x: 18, y: 290, w: 354, h: 120 },
            zoom: {
              x: 18,
              y: 290,
              w: 354,
              h: 118,
              captionFr: 'Champ URL publique utilisée dans les QR imprimés',
              captionAr: 'حقل الرابط العام المدمج داخل رموز QR المطبوعة',
            },
          },
          {
            num: 3,
            titleFr: 'Coordonnées légales (RC, ICE, IF)',
            titleAr: 'البيانات القانونية للمقاولة (RC, ICE)',
            textFr: 'Ces mentions s’impriment automatiquement en bas de vos Factures et BL.',
            textAr: 'تُطبع تلقائياً أسفل الفواتير وبونات التسليم.',
            rect: { x: 18, y: 428, w: 354, h: 146 },
          },
          {
            num: 4,
            titleFr: 'Imprimante thermique & Scanner 2D',
            titleAr: 'الطابعة الحرارية وقارئ الباركود',
            textFr: 'Réglez le format ticket (80mm / A4) et la correction clavier AZERTY pour douchette.',
            textAr: 'ضبط ورق الطباعة 80mm/A4 ومعالجة قراءة الباركود السريعة.',
            rect: { x: 18, y: 592, w: 354, h: 174 },
          },
        ],
      },
      {
        screenId: '07-sync-center',
        titleFr: 'Centre de Synchronisation Multi-Appareils',
        titleAr: 'مركز المزامنة ثنائية الاتجاه بين الأجهزة',
        subtitleFr: 'Fusionnez vos ventes et articles entre PC, Android et iPhone sans rien écraser.',
        subtitleAr: 'زامن المبيعات والمنتجات بين الحاسوب والأندرويد والآيفون بأمان وتشفير كامل.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Mode Cloud GitHub chiffré (AES-256)',
            titleAr: 'المزامنة السحابية المشفرة',
            textFr: 'Renseignez dépôt, token et phrase secrète : les données sont chiffrées avant envoi.',
            textAr: 'أدخل بيانات المستودع وعبارة التشفير لحماية بياناتك سحابياً.',
            rect: { x: 18, y: 120, w: 354, h: 178 },
          },
          {
            num: 2,
            titleFr: 'Serveur Wi-Fi LAN Boutique',
            titleAr: 'شبكة Wi-Fi المحلية داخل المتجر',
            textFr: 'Partagez le PC sur le Wi-Fi local pour synchroniser les téléphones sans Internet.',
            textAr: 'حوّل الحاسوب إلى نقطة مزامنة محلية لهواتف المتجر بدون إنترنت.',
            rect: { x: 18, y: 318, w: 354, h: 162 },
          },
          {
            num: 3,
            titleFr: 'Jumelage rapide par QR (GASYNC1)',
            titleAr: 'الربط الفوري عبر رمز QR',
            textFr: 'Scannez ce QR depuis un autre appareil pour copier toute la configuration chiffrée.',
            textAr: 'امسح رمز QR من الجهاز الثاني لنقل إعدادات المزامنة فوراً.',
            rect: { x: 18, y: 498, w: 354, h: 156 },
            zoom: {
              x: 105,
              y: 506,
              w: 180,
              h: 138,
              captionFr: 'QR code chiffré de jumelage inter-appareils',
              captionAr: 'رمز QR لربط أجهزة المتجر في ثوانٍ',
            },
          },
          {
            num: 4,
            titleFr: 'Bouton Synchroniser maintenant',
            titleAr: 'زر المزامنة الفورية الآن',
            textFr: 'Lance la fusion bidirectionnelle sans perte et affiche le résumé des ajouts/mises à jour.',
            textAr: 'ينفذ الدمج الثنائي بدون فقدان ويظهر إحصائية العناصر المحدثة.',
            rect: { x: 18, y: 676, w: 354, h: 74 },
          },
        ],
      },
      {
        screenId: '08-settings-branches',
        titleFr: 'Gestion des succursales',
        titleAr: 'إدارة الفروع ونقاط البيع',
        subtitleFr: 'Créez vos différentes boutiques ou showrooms pour isoler ou regrouper les ventes.',
        subtitleAr: 'أضف فروع متجرك أو صالات العرض لربط كل موظف ومبيعة بالفرع الصحيح.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Liste des succursales actives',
            titleAr: 'قائمة الفروع الحالية',
            textFr: 'Visualisez chaque succursale avec sa ville, son code et son statut actif.',
            textAr: 'استعرض جميع الفروع المسجلة ورموزها والمدينة.',
            rect: { x: 18, y: 152, w: 354, h: 224 },
          },
          {
            num: 2,
            titleFr: 'Ajouter ou modifier une succursale',
            titleAr: 'إضافة فرع جديد أو تعديله',
            textFr: 'Saisissez le nom du point de vente et associez-lui automatiquement un entrepôt.',
            textAr: 'أدخل اسم الفرع وعنوانه لربطه بالموظفين والمخازن.',
            rect: { x: 18, y: 398, w: 354, h: 214 },
          },
        ],
      },
      {
        screenId: '09-settings-users',
        titleFr: 'Utilisateurs & permissions granulaires',
        titleAr: 'المستخدمون وصلاحيات الفريق',
        subtitleFr: 'Contrôlez exactement ce que chaque vendeur peut voir, vendre ou supprimer.',
        subtitleAr: 'تحكم بدقة في الأقسام المسموحة لكل موظف (المبيعات، الأسعار، الحذف، التقارير).',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Comptes équipe existants',
            titleAr: 'قائمة حسابات الفريق',
            textFr: 'Modifiez un vendeur, réinitialisez son mot de passe ou désactivez un accès.',
            textAr: 'عدّل حساب أي موظف أو أعد تعيين كلمة مروره أو أوقفه.',
            rect: { x: 18, y: 152, w: 354, h: 196 },
          },
          {
            num: 2,
            titleFr: 'Matrice de droits (Caisse, Prix d’achat...)',
            titleAr: 'مصفوفة الصلاحيات الدقيقة',
            textFr: 'Masquez les prix d’achat fournisseur ou la suppression de factures aux caissiers.',
            textAr: 'أخفِ أسعار الشراء أو صلاحية الحذف والتقارير الحساسة عن البائعين.',
            rect: { x: 18, y: 370, w: 354, h: 256 },
            zoom: {
              x: 20,
              y: 374,
              w: 350,
              h: 152,
              captionFr: 'Cases à cocher des permissions sensibles',
              captionAr: 'خيارات تحديد صلاحيات المشاهدة والتعديل والحذف',
            },
          },
        ],
      },
      {
        screenId: '10-settings-security',
        titleFr: 'Sécurité Admin & Journaux d’accès',
        titleAr: 'أمان المدير وسجل المحاولات',
        subtitleFr: 'Protégez les réglages critiques et surveillez les tentatives de connexion.',
        subtitleAr: 'فعّل قفل المدير العام وراقب الجلسات المفتوحة ومحاولات الدخول.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Mot de passe Admin & Politique verrouillage',
            titleAr: 'سياسة القفل التلقائي وكلمة مرور المدير',
            textFr: 'Limitez les essais échoués et définissez la durée de verrouillage automatique.',
            textAr: 'حدد عدد المحاولات الخاطئة ومدة الإغلاق المؤقت لحماية الحساب.',
            rect: { x: 18, y: 154, w: 354, h: 224 },
          },
          {
            num: 2,
            titleFr: 'Sessions actives & Journal d’audit',
            titleAr: 'الجلسات النشطة وسجل الأمان',
            textFr: 'Déconnectez à distance une session ouverte et consultez les événements récents.',
            textAr: 'انهِ أي جلسة نشطة عن بُعد وراجع سجل أحداث الحماية.',
            rect: { x: 18, y: 400, w: 354, h: 254 },
          },
        ],
      },
      {
        screenId: '10b-settings-security-vendor',
        titleFr: 'Clé publique & Support Vendeur',
        titleAr: 'مفتاح الأمان والدعم الخاص بالبائع',
        subtitleFr: 'Vérifiez l’empreinte Ed25519 garantissant l’authenticité de votre licence.',
        subtitleAr: 'تأكد من مفتاح التحقق التشفيري Ed25519 الخاص بالنسخة والترخيص.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Clé publique Vendeur intégrée',
            titleAr: 'المفتاح العمومي المدمج للبائع',
            textFr: 'Affiche la source de confiance utilisée pour vérifier les licences hors-ligne LIC1.',
            textAr: 'يعرض مصدر التشفير المعتمد للتحقق من أكواد التفعيل بدون إنترنت.',
            rect: { x: 18, y: 162, w: 354, h: 188 },
          },
          {
            num: 2,
            titleFr: 'Studio Vendeur & Assistance',
            titleAr: 'أداة التوليد والدعم الفني',
            textFr: 'Ouvre l’atelier vendeur (si autorisé) ou copie votre identifiant d’installation.',
            textAr: 'يفتح استوديو البائع أو ينسخ معرف التثبيت للمساعدة السريعة.',
            rect: { x: 18, y: 374, w: 354, h: 176 },
          },
        ],
      },
      {
        screenId: '11-license-modal',
        titleFr: 'Licence & Période d’essai gratuite',
        titleAr: 'الترخيص وفترة التجربة المجانية',
        subtitleFr: 'Consultez les jours restants et activez un code hors-ligne LIC1 ou en ligne.',
        subtitleAr: 'راقب الأيام المتبقية وأدخل كود التفعيل LIC1 أو رابط التحقق السحابي.',
        quickAction: 'open-settings',
        steps: [
          {
            num: 1,
            titleFr: 'Statut actuel & Identifiant d’installation',
            titleAr: 'حالة الترخيص ومعرّف الجهاز',
            textFr: 'Copiez votre Install ID à transmettre au vendeur pour générer votre licence.',
            textAr: 'انسخ معرّف التثبيت (Install ID) لإرساله للبائع واستلام كود التفعيل.',
            rect: { x: 20, y: 130, w: 350, h: 174 },
            zoom: {
              x: 24,
              y: 224,
              w: 342,
              h: 72,
              captionFr: 'Copie en un clic de votre Install ID unique',
              captionAr: 'نسخ معرّف الجهاز الفريد بضغطة واحدة',
            },
          },
          {
            num: 2,
            titleFr: 'Activation hors-ligne par code LIC1',
            titleAr: 'التفعيل بدون إنترنت عبر كود LIC1',
            textFr: 'Collez le code reçu (LIC1...) et validez : le déblocage est immédiat même sans Wi-Fi.',
            textAr: 'ألصق كود LIC1 واضغط تفعيل ليتم فك القفل فوراً حتى بدون إنترنت.',
            rect: { x: 20, y: 326, w: 350, h: 206 },
          },
          {
            num: 3,
            titleFr: 'Synchronisation de licence en ligne',
            titleAr: 'التحقق السحابي من الترخيص',
            textFr: 'Actualisez à distance si votre abonnement vient d’être renouvelé par le vendeur.',
            textAr: 'اضغط تحديث للتحقق من تمديد الاشتراك عن بُعد.',
            rect: { x: 20, y: 556, w: 350, h: 132 },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-3',
    num: 3,
    navLabelFr: 'Inventaire & Entrepôts',
    navLabelAr: 'المخزون والمستودعات',
    titleFr: 'Inventaire, Détails Article, Entrepôts & BS',
    titleAr: 'المخزون وتفاصيل التحف والمستودعات وبون الإخراج',
    introFr:
      'Filtrez votre galerie par stock, catégorie, couleur ou entrepôt, consultez la fiche détaillée de chaque antiquité, gérez vos dépôts multiples et créez vos bons de sortie (BS).',
    introAr:
      'تصفح معرض التحف، صفِّ النتائج حسب المخزن والفئة واللون، اطّلع على البطاقة المفصلة، أدر المستودعات المتعددة وأصدر بونات الإخراج.',
    highlightsFr: [
      'Filtres instantanés En stock / Vendus + Recherche code ou texte',
      'Cartes illustrées avec stock, prix de revient, prix de vente et actions directes',
      'Vue détaillée avec galerie multi-photos, vidéo, partage social et impression',
      'Transferts et mouvements entre entrepôts avec Bons de Sortie (BS)',
    ],
    highlightsAr: [
      'تصفية فورية للمتوفر أو المباع مع البحث بالاسم أو الرمز',
      'بطاقات واضحة تعرض الكمية والأسعار وأزرار المعاينة والباركود',
      'معاينة تفصيلية للصور والفيديو مع أزرار المشاركة والطباعة',
      'تنظيم المخازن المتعددة وإصدار بونات إخراج البضاعة (BS)',
    ],
    plates: [
      {
        screenId: '12-inventory-top',
        titleFr: 'Barre de recherche, KPI & Filtres stock',
        titleAr: 'شريط البحث والإحصائيات وفلاتر المخزون',
        subtitleFr: 'Retrouvez n’importe quelle pièce en 1 seconde et exportez le catalogue Excel.',
        subtitleAr: 'اعثر على أي قطعة في ثانية وراقب القيمة الإجمالية وصدّر إلى Excel.',
        steps: [
          {
            num: 1,
            titleFr: 'Résumé Références & Valeur globale',
            titleAr: 'ملخص عدد القطع والقيمة المالية',
            textFr: 'Affiche le total d’articles actifs, la valeur de vente estimée et le coût investi.',
            textAr: 'يوضح إجمالي القطع المتوفرة وقيمة البيع وتكلفة الشراء.',
            rect: { x: 18, y: 120, w: 354, h: 112 },
          },
          {
            num: 2,
            titleFr: 'Barre de recherche & Boutons Excel / BS',
            titleAr: 'مربع البحث وأزرار التصدير والاستيراد',
            textFr: 'Cherchez par nom ou code (ex. L0001), importez ou exportez au format .xlsx.',
            textAr: 'ابحث بالرمز أو الاسم، أو صدّر واستورد ملفات Excel مباشرة.',
            rect: { x: 18, y: 252, w: 354, h: 120 },
          },
          {
            num: 3,
            titleFr: 'Filtres En stock / Vendus & Entrepôt',
            titleAr: 'تصفية المتوفر / المباع والمستودعات',
            textFr: 'Isolez les pièces disponibles, déjà vendues ou situées dans un dépôt précis.',
            textAr: 'اعرض القطع المتوفرة فقط أو المباعة أو التابعة لمخزن محدد.',
            rect: { x: 18, y: 394, w: 354, h: 138 },
            zoom: {
              x: 18,
              y: 394,
              w: 354,
              h: 96,
              captionFr: 'Filtres rapides statut et attributs',
              captionAr: 'أزرار التصفية حسب الحالة والمخزن والفئة',
            },
          },
        ],
      },
      {
        screenId: '13-inventory-cards',
        titleFr: 'Grille de cartes produits & actions rapides',
        titleAr: 'شبكة بطاقات المنتجات والإجراءات السريعة',
        subtitleFr: 'Chaque carte réunit photo, code série, quantité, prix et boutons QR/Partage.',
        subtitleAr: 'تضم كل بطاقة الصورة والرمز والكمية والسعر وأزرار QR والمشاركة.',
        steps: [
          {
            num: 1,
            titleFr: 'Badge code série & quantité restante',
            titleAr: 'رمز القطعة وشارة الكمية المتوفرة',
            textFr: 'Identifie immédiatement le code unique (ex. A0012) et le stock restant.',
            textAr: 'يعرض الرمز الفريد للقطعة وعدد الوحدات المتبقية.',
            rect: { x: 20, y: 140, w: 350, h: 170 },
          },
          {
            num: 2,
            titleFr: 'Dimensions, catégorie & prix converti',
            titleAr: 'الأبعاد والفئة والسعر المحوّل',
            textFr: 'Affiche le prix dans la devise sélectionnée ainsi que les dimensions en cm.',
            textAr: 'يعرض السعر بالعملة المختارة والأبعاد بالسنتيمتر.',
            rect: { x: 20, y: 326, w: 350, h: 128 },
          },
          {
            num: 3,
            titleFr: 'Boutons QR, Partager & Fiche numérique',
            titleAr: 'أزرار رمز QR والمشاركة والملف الرقمي',
            textFr: 'Ouvrez l’étiquette QR imprimable, partagez sur WhatsApp/Meta ou voyez la fiche web.',
            textAr: 'اطبع ملصق QR، شارك على واتساب، أو افتح الملف الرقمي للقطعة.',
            rect: { x: 20, y: 472, w: 350, h: 86 },
            zoom: {
              x: 20,
              y: 470,
              w: 350,
              h: 88,
              captionFr: 'Barre d’actions rapides sur chaque carte produit',
              captionAr: 'شريط الأزرار السريعة أسفل كل بطاقة منتج',
            },
          },
        ],
      },
      {
        screenId: '14-product-detail',
        titleFr: 'Fiche détaillée complète du produit',
        titleAr: 'صفحة التفاصيل الكاملة للتحفة',
        subtitleFr: 'Inspectez toutes les photos, prix d’achat/vente, historique et boutons d’édition.',
        subtitleAr: 'عاين جميع الصور والفيديوهات وتفاصيل التكلفة والسجل الكامل مع خيارات التعديل.',
        steps: [
          {
            num: 1,
            titleFr: 'Carrousel photos & vidéos HD',
            titleAr: 'معرض الصور والفيديو عالي الدقة',
            textFr: 'Faites défiler toutes les prises de vue de la pièce ou lancez la vidéo.',
            textAr: 'تنقّل بين جميع صور القطعة أو شغّل الفيديو المسجل.',
            rect: { x: 20, y: 110, w: 350, h: 242 },
          },
          {
            num: 2,
            titleFr: 'Tableau prix, marge, dimensions & dépôt',
            titleAr: 'بيانات السعر والتكلفة والمستودع والأبعاد',
            textFr: 'Consultez coût de revient (achat + frais), prix de vente conseillé et fournisseur.',
            textAr: 'يعرض سعر الشراء والمصاريف وسعر البيع واسم المورد والمستودع.',
            rect: { x: 20, y: 374, w: 350, h: 214 },
          },
          {
            num: 3,
            titleFr: 'Modifier, Imprimer fiche, QR & Supprimer',
            titleAr: 'التعديل والطباعة وQR والحذف',
            textFr: 'Modifiez la fiche, imprimez le rapport produit PDF ou générez son étiquette QR.',
            textAr: 'عدّل البيانات، اطبع ورقة المنتج PDF، أو افتح بطاقة QR.',
            rect: { x: 20, y: 612, w: 350, h: 112 },
          },
        ],
      },
      {
        screenId: '15-warehouses',
        titleFr: 'Gestion des Entrepôts & Dépôts',
        titleAr: 'إدارة المستودعات والمخازن',
        subtitleFr: 'Organisez vos pièces par salle, galerie, atelier ou réserve.',
        subtitleAr: 'أنشئ مستودعات متعددة (المعرض، الورشة، المخزن الرئيسي) وتابع محتوى كل منها.',
        steps: [
          {
            num: 1,
            titleFr: 'Liste des entrepôts & compteurs',
            titleAr: 'قائمة المستودعات وعدد القطع',
            textFr: 'Affiche le nombre d’articles et la valeur stockée dans chaque dépôt.',
            textAr: 'يعرض عدد التحف وقيمتها المالية داخل كل مستودع.',
            rect: { x: 20, y: 136, w: 350, h: 266 },
          },
          {
            num: 2,
            titleFr: 'Créer ou renommer un entrepôt',
            titleAr: 'إضافة مستودع جديد أو تعديله',
            textFr: 'Ajoutez un nouveau lieu de stockage avec localisation et description.',
            textAr: 'أدخل اسم المستودع وموقعه لحفظه وربط المنتجات به.',
            rect: { x: 20, y: 424, w: 350, h: 214 },
          },
        ],
      },
      {
        screenId: '16-exit-slips',
        titleFr: 'Bons de Sortie (BS) & Transferts',
        titleAr: 'بونات الإخراج (BS) وتحويل المخزون',
        subtitleFr: 'Enregistrez les sorties vers exposition, atelier ou transfert inter-dépôts.',
        subtitleAr: 'سجّل خروج القطع نحو المعارض أو الترميم أو التحويل بين المخازن مع وثيقة مطبوعة.',
        steps: [
          {
            num: 1,
            titleFr: 'Historique des Bons de Sortie (BS)',
            titleAr: 'سجل بونات الإخراج الصادرة',
            textFr: 'Retrouvez chaque BS numéroté avec motif, destination et statut de retour.',
            textAr: 'يعرض جميع بونات الإخراج المرقمة مع السبب والوجهة.',
            rect: { x: 20, y: 136, w: 350, h: 244 },
          },
          {
            num: 2,
            titleFr: 'Nouveau BS & sélection d’articles',
            titleAr: 'إنشاء بون إخراج واختيار القطع',
            textFr: 'Choisissez le motif (prêt, restauration, transfert), les pièces et imprimez le bon.',
            textAr: 'حدد السبب واختر القطع المراد إخراجها ثم اطبع البون أو صدّره.',
            rect: { x: 20, y: 402, w: 350, h: 264 },
            zoom: {
              x: 20,
              y: 570,
              w: 350,
              h: 96,
              captionFr: 'Validation & impression du Bon de Sortie BS',
              captionAr: 'اعتماد وطباعة بون الإخراج الرسمي',
            },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-4',
    num: 4,
    navLabelFr: 'Nouvel article',
    navLabelAr: 'إضافة منتج جديد',
    titleFr: 'Ajouter un Nouvel Article (Photos, Prix & Entrée)',
    titleAr: 'إضافة تحفة جديدة (الصور، الأسعار، وبون الإدخال)',
    introFr:
      'Saisissez une nouvelle antiquité en quelques secondes : filmez ou importez jusqu’à 10 médias, laissez le système générer le code unique, renseignez dimensions/prix et générez automatiquement le Bon d’Entrée.',
    introAr:
      'سجّل أي تحفة جديدة في ثوانٍ: صوّر بالكاميرا أو استورد صوراً وفيديو، ولّد الرمز تلقائياً، أدخل الأبعاد والأسعار مع إنشاء بون الإدخال تلقائياً.',
    highlightsFr: [
      'Compression automatique des photos HD + enregistrement vidéo caméra',
      'Saisie bilingue assistée et codification unique personnalisable (L0001...)',
      'Calcul instantané du coût de revient total (Prix d’achat + Frais)',
      'Création optionnelle du Bon d’Entrée (BE) et affectation Entrepôt/Fournisseur',
    ],
    highlightsAr: [
      'ضغط تلقائي للصور عالية الجودة مع دعم تصوير الفيديو مباشرة',
      'ترميز تلقائي فريد للقطعة مع إمكانية التعديل اليدوي',
      'حساب فوري للتكلفة الإجمالية (سعر الشراء + المصاريف)',
      'إمكانية توليد بون إدخال (BE) تلقائياً وربط المورد والمخزن',
    ],
    plates: [
      {
        screenId: '17-product-form-top',
        titleFr: 'Médias, Code unique & Désignation',
        titleAr: 'الصور والفيديو والرمز والاسم',
        subtitleFr: 'Prenez en photo la pièce et renseignez son nom et son code d’inventaire.',
        subtitleAr: 'التقط صور التحفة وأدخل اسمها والرمز الخاص بها.',
        quickAction: 'add-product',
        steps: [
          {
            num: 1,
            titleFr: 'Caméra directe & Import galerie',
            titleAr: 'الكاميرا المباشرة والاستيراد من الهاتف',
            textFr: 'Capturez photos ou clips vidéo sur place ou sélectionnez depuis votre téléphone.',
            textAr: 'التقط صوراً أو فيديو مباشرة أو استورد عدة ملفات من المعرض.',
            rect: { x: 20, y: 120, w: 350, h: 174 },
            zoom: {
              x: 20,
              y: 120,
              w: 350,
              h: 92,
              captionFr: 'Boutons Caméra HD et Importer depuis galerie',
              captionAr: 'أزرار التصوير المباشر والاستيراد من الهاتف',
            },
          },
          {
            num: 2,
            titleFr: 'Code série automatique ou personnalisé',
            titleAr: 'رمز القطعة التلقائي أو المخصص',
            textFr: 'Généré automatiquement (L0001...) ou saisissez votre propre référence d’atelier.',
            textAr: 'يتم توليده تلقائياً أو يمكنك كتابة رمز خاص بك.',
            rect: { x: 20, y: 314, w: 350, h: 126 },
          },
          {
            num: 3,
            titleFr: 'Nom, catégorie, couleur & description',
            titleAr: 'الاسم والفئة واللون والوصف',
            textFr: 'Complétez les caractéristiques pour faciliter la recherche et l’affichage client.',
            textAr: 'أدخل اسم القطعة والفئة واللون والوصف المفصل.',
            rect: { x: 20, y: 460, w: 350, h: 244 },
          },
        ],
      },
      {
        screenId: '18-product-form-bottom',
        titleFr: 'Dimensions, Prix, Entrepôt & Enregistrement',
        titleAr: 'الأبعاد والأسعار والمخزن والحفظ',
        subtitleFr: 'Complétez mesures, quantités, prix d’achat/vente et validez la création.',
        subtitleAr: 'أدخل المقاسات والكمية وأسعار الشراء والبيع والمورد ثم احفظ البطاقة.',
        quickAction: 'add-product',
        steps: [
          {
            num: 1,
            titleFr: 'Dimensions (cm) & Quantité',
            titleAr: 'الأبعاد بالسنتيمتر والكمية',
            textFr: 'Indiquez Longueur × Largeur × Hauteur × Épaisseur, nombre de pièces et stock initial.',
            textAr: 'أدخل الطول والعرض والارتفاع والسمك وعدد الأجزاء والكمية.',
            rect: { x: 20, y: 112, w: 350, h: 162 },
          },
          {
            num: 2,
            titleFr: 'Prix d’achat, Frais & Prix de vente',
            titleAr: 'سعر الشراء والمصاريف وسعر البيع',
            textFr: 'Le coût unitaire net s’additionne automatiquement pour suivre vos marges exactes.',
            textAr: 'يحسب التطبيق التكلفة الإجمالية تلقائياً لمراقبة هامش الربح.',
            rect: { x: 20, y: 294, w: 350, h: 164 },
          },
          {
            num: 3,
            titleFr: 'Entrepôt, Fournisseur & Bon d’Entrée BE',
            titleAr: 'المستودع والمورد وبون الإدخال BE',
            textFr: 'Associez le fournisseur et générez un BE officiel dès la création du produit.',
            textAr: 'اربط القطعة بالمورد والمخزن وأنشئ بون إدخال BE تلقائياً.',
            rect: { x: 20, y: 476, w: 350, h: 160 },
          },
          {
            num: 4,
            titleFr: 'Bouton Enregistrer l’article',
            titleAr: 'زر حفظ المنتج الجديد',
            textFr: 'Enregistre la fiche, crée son QR Code unique et déclenche la sync si activée.',
            textAr: 'يحفظ المنتج ويولّد رمز QR الفريد الخاص به فوراً.',
            rect: { x: 20, y: 660, w: 350, h: 68 },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-5',
    num: 5,
    navLabelFr: 'Caisse (POS) & Ventes',
    navLabelAr: 'نقطة البيع والكاشير',
    titleFr: 'Caisse (POS), Paiements, Clôture & Documents BCSS',
    titleAr: 'نقطة البيع والدفع وإقفال الصندوق والوثائق المساعدة',
    introFr:
      'Encaissez rapidement au comptoir ou sur tablette : ajoutez des articles au panier par recherche ou scan QR, appliquez des remises, combinez plusieurs moyens de paiement, suivez votre caisse journalière et émettez Devis, Avoirs, Retours ou Bons de caisse.',
    introAr:
      'أتمم المبيعات بسرعة: أضف المنتجات للسلة بالبحث أو مسح QR، طبّق الخصومات، استلم الدفع النقدي أو المختلط، راقب رصيد اليوم، وأصدر عروض الأسعار وبونات الائتمان والمرتجعات.',
    highlightsFr: [
      'Panier multi-articles avec remise ligne par ligne et ajout par scan QR',
      'Paiement Espèces, Carte, Virement, Chèque ou Mixte avec rendu monnaie',
      'Journal de caisse journalier détaillé et solde net en temps réel',
      'Onglet BCSS : Bons de Caisse, Bons de Crédit, Devis & Bons de Retour',
    ],
    highlightsAr: [
      'سلة متعددة المنتجات مع خصم لكل سطر وإضافة سريعة بمسح QR',
      'دفع نقدي أو بالبطاقة أو التحويل أو الشيك أو دفع مختلط متعدد',
      'ميزان الصندوق اليومي لحساب المداخيل والمصاريف الصافية',
      'إدارة بونات الصندوق والائتمان وعروض الأسعار والمرتجعات (BCSS)',
    ],
    plates: [
      {
        screenId: '19-caisse-top',
        titleFr: 'Ouverture Caisse POS & Sélection client',
        titleAr: 'واجهة نقطة البيع واختيار العميل',
        subtitleFr: 'Choisissez le type de document (BL ou Facture), le client et scannez vos pièces.',
        subtitleAr: 'حدّد نوع الوثيقة (BL أو فاتورة) واسم العميل وأضف القطع.',
        quickAction: 'open-caisse',
        steps: [
          {
            num: 1,
            titleFr: 'Onglets Caisse / Factures / Caisse du jour / BCSS',
            titleAr: 'تبويبات الكاشير والفواتير والرصيد اليومي',
            textFr: 'Naviguez entre la vente comptoir, les factures émises, le bilan et les bons.',
            textAr: 'انتقل بسهولة بين نقطة البيع وسجل الفواتير وحصيلة اليوم.',
            rect: { x: 18, y: 108, w: 354, h: 74 },
          },
          {
            num: 2,
            titleFr: 'Type document (BL / Facture) & Client',
            titleAr: 'اختيار بون التسليم أو الفاتورة والعميل',
            textFr: 'Sélectionnez un client enregistré (ou comptoir) et le format officiel du document.',
            textAr: 'اختر العميل المسجل أو بيعاً مباشراً وحدد نوع الوثيقة.',
            rect: { x: 18, y: 200, w: 354, h: 176 },
          },
          {
            num: 3,
            titleFr: 'Recherche catalogue ou Scan QR direct',
            titleAr: 'البحث عن منتج أو المسح المباشر بـ QR',
            textFr: 'Scannez l’étiquette d’une pièce pour l’ajouter instantanément au panier.',
            textAr: 'امسح رمز QR أو ابحث بالاسم لإضافة القطعة فوراً إلى السلة.',
            rect: { x: 18, y: 396, w: 354, h: 146 },
            zoom: {
              x: 20,
              y: 396,
              w: 350,
              h: 86,
              captionFr: 'Champ recherche rapide & bouton Scanner QR caisse',
              captionAr: 'البحث السريع وزر مسح QR المباشر للكاشير',
            },
          },
        ],
      },
      {
        screenId: '20-caisse-cart',
        titleFr: 'Panier de vente, Quantités & Remises',
        titleAr: 'سلة المبيعات والكميات والخصومات',
        subtitleFr: 'Ajustez les quantités, modifiez le prix unitaire ou appliquez une remise (%).',
        subtitleAr: 'عدّل الكميات وسعر الوحدة وأضف نسبة الخصم قبل الدفع.',
        quickAction: 'open-caisse',
        steps: [
          {
            num: 1,
            titleFr: 'Lignes d’articles & contrôle stock',
            titleAr: 'قائمة العناصر والكمية المطلوبة',
            textFr: 'Incrémentez/décrémentez la quantité sans dépasser le stock disponible.',
            textAr: 'تحكم في الكمية مع التحقق التلقائي من الرصيد المتاح في المخزون.',
            rect: { x: 18, y: 126, w: 354, h: 256 },
          },
          {
            num: 2,
            titleFr: 'Prix négocié & Remise en pourcentage',
            titleAr: 'تعديل السعر والخصم بالنسبة المئوية',
            textFr: 'Appliquez une remise commerciale en % : le total net se recalcule en direct.',
            textAr: 'أدخل نسبة الخصم % ليُحسب الإجمالي الصافي فوراً.',
            rect: { x: 18, y: 402, w: 354, h: 158 },
          },
          {
            num: 3,
            titleFr: 'Récapitulatif Total TTC & Profit estimé',
            titleAr: 'ملخص المبلغ الإجمالي وصافي السلة',
            textFr: 'Vérifiez le montant final avant de passer au règlement.',
            textAr: 'راجع المبلغ النهائي قبل الانتقال لخطوة الدفع.',
            rect: { x: 18, y: 582, w: 354, h: 112 },
          },
        ],
      },
      {
        screenId: '21-caisse-payment',
        titleFr: 'Règlement Multi-Modes & Validation Vente',
        titleAr: 'الدفع متعدد الوسائل وتأكيد البيع',
        subtitleFr: 'Encaissez en espèces, chèque, LCN ou paiement combiné et imprimez le ticket.',
        subtitleAr: 'سجّل الدفع نقداً أو بشيك أو تحويل أو دفع مقسم مع طباعة الفاتورة.',
        quickAction: 'open-caisse',
        steps: [
          {
            num: 1,
            titleFr: 'Modes de paiement (Espèces, Carte, Chèque...)',
            titleAr: 'طرق الدفع (نقدي، بطاقة، شيك، كمبيالة)',
            textFr: 'Choisissez un mode unique ou activez le mode Mixte pour répartir le montant.',
            textAr: 'اختر طريقة دفع واحدة أو الدفع المختلط لتقسيم المبلغ.',
            rect: { x: 18, y: 126, w: 354, h: 192 },
          },
          {
            num: 2,
            titleFr: 'Référence chèque / virement & portefeuille',
            titleAr: 'بيانات الشيك أو التحويل ومحفظة الأداء',
            textFr: 'Les chèques et effets s’ajoutent automatiquement au Portefeuille à encaisser.',
            textAr: 'تُضاف الشيكات والأوراق التجارية تلقائياً إلى محفظة المتابعة.',
            rect: { x: 18, y: 338, w: 354, h: 186 },
          },
          {
            num: 3,
            titleFr: 'Valider la vente & Imprimer ticket / Facture',
            titleAr: 'تأكيد البيع وطباعة الوصل أو الفاتورة',
            textFr: 'Déduit immédiatement le stock, crée la facture/BL et lance l’impression thermique ou PDF.',
            textAr: 'يخصم الكمية من المخزون ويصدر الفاتورة جاهزة للطباعة فوراً.',
            rect: { x: 18, y: 548, w: 354, h: 124 },
            zoom: {
              x: 20,
              y: 552,
              w: 350,
              h: 96,
              captionFr: 'Bouton final Valider l’encaissement POS',
              captionAr: 'زر تأكيد البيع وإصدار الوثيقة',
            },
          },
        ],
      },
      {
        screenId: '22-caisse-daily-balance',
        titleFr: 'Solde & Journal de Caisse Journalier',
        titleAr: 'رصيد الصندوق اليومي وكشف المداخيل',
        subtitleFr: 'Suivez les encaissements du jour par mode de paiement et la trésorerie nette.',
        subtitleAr: 'راقب مداخيل اليوم حسب كل وسيلة دفع وصافي السيولة النقدية.',
        quickAction: 'open-caisse',
        steps: [
          {
            num: 1,
            titleFr: 'Sélecteur de date & totaux du jour',
            titleAr: 'اختيار اليوم وإجمالي المبيعات',
            textFr: 'Consultez les ventes espèces, carte, virements et bons de caisse pour n’importe quel jour.',
            textAr: 'اعرض مبيعات اليوم موزعة بين النقدي والبنكي وبونات الصندوق.',
            rect: { x: 18, y: 132, w: 354, h: 214 },
          },
          {
            num: 2,
            titleFr: 'Détail des mouvements & clôture',
            titleAr: 'تفاصيل العمليات وحساب الصافي',
            textFr: 'Vérifiez chaque opération encaissée ou décaissée avant de fermer la boutique.',
            textAr: 'راجع كل عملية قبض أو صرف قبل إغلاق المتجر.',
            rect: { x: 18, y: 368, w: 354, h: 296 },
          },
        ],
      },
      {
        screenId: '23-caisse-bcss',
        titleFr: 'Bons de Caisse, Crédit, Devis & Retours (BCSS)',
        titleAr: 'بونات الصندوق والائتمان وعروض الأسعار والمرتجعات',
        subtitleFr: 'Gérez devis clients, bons à crédit à regrouper en facture, et retours stock.',
        subtitleAr: 'أنشئ عروض الأسعار، بونات الائتمان القابلة للتحويل لفاتورة، ومرتجعات السلع.',
        quickAction: 'open-caisse',
        steps: [
          {
            num: 1,
            titleFr: 'Sous-onglets BC / Crédit / Devis / Retour',
            titleAr: 'الأقسام الأربعة: صندوق، ائتمان، عرض سعر، مرتجع',
            textFr: 'Choisissez le type de bon à consulter ou émettre.',
            textAr: 'اختر نوع الوثيقة التي تريد إنشاءها أو مراجعتها.',
            rect: { x: 18, y: 126, w: 354, h: 96 },
          },
          {
            num: 2,
            titleFr: 'Création rapide & conversion vers Facture',
            titleAr: 'الإنشاء والتحويل المباشر لفاتورة',
            textFr: 'Regroupez plusieurs bons de crédit d’un client en une facture unique en un clic.',
            textAr: 'حوّل عدة بونات ائتمان لنفس العميل إلى فاتورة واحدة بلمسة زر.',
            rect: { x: 18, y: 244, w: 354, h: 392 },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-6',
    num: 6,
    navLabelFr: 'Bons de livraison',
    navLabelAr: 'بونات التسليم والفواتير',
    titleFr: 'Factures, Bons de Livraison (BL) & Regroupement',
    titleAr: 'سجل الفواتير وبونات التسليم (BL) والتحويل',
    introFr:
      'Retrouvez toutes vos ventes émises, filtrez par période ou client, réimprimez en A4 ou ticket 80mm, convertissez un ou plusieurs BL en Facture formelle numérotée ou générez une expédition.',
    introAr:
      'استعرض جميع المبيعات، ابحث حسب التاريخ أو العميل، أعد الطباعة بصيغة A4 أو حرارية، حوّل بونات التسليم إلى فواتير رسمية أو أنشئ شحنة.',
    highlightsFr: [
      'Historique complet Factures FAC-... et Bons de Livraison BL-...',
      'Conversion directe d’un BL (ou groupe de BL) en Facture officielle',
      'Impression A4 professionnelle avec RC/ICE, ou ticket thermique 80mm',
      'Envoi vers le module Expéditions ou annulation avec remise en stock',
    ],
    highlightsAr: [
      'سجل كامل للفواتير وبونات التسليم مع حالة الطباعة',
      'تحويل بون تسليم أو مجموعة بونات إلى فاتورة رسمية',
      'طباعة احترافية A4 أو تذكرة حرارية 80mm أو تصدير صورة PNG',
      'إرسال مباشر نحو الشحن أو إلغاء الفاتورة مع إرجاع المخزون',
    ],
    plates: [
      {
        screenId: '24-invoices-bl',
        titleFr: 'Liste Factures & Bons de Livraison (BL)',
        titleAr: 'قائمة الفواتير وبونات التسليم (BL)',
        subtitleFr: 'Filtrez, imprimez, convertissez un BL en Facture ou créez un bon d’expédition.',
        subtitleAr: 'صفِّ المبيعات، اطبع الوثائق، حوّل BL إلى فاتورة أو افتح التوصيل.',
        quickAction: 'open-caisse',
        steps: [
          {
            num: 1,
            titleFr: 'Filtres par date, client & type (BL / FAC)',
            titleAr: 'التصفية حسب التاريخ والعميل والنوع',
            textFr: 'Ciblez rapidement les BL non encore facturés ou les ventes d’une période.',
            textAr: 'ابحث عن بونات التسليم غير المفوترة أو مبيعات فترة محددة.',
            rect: { x: 18, y: 120, w: 354, h: 156 },
          },
          {
            num: 2,
            titleFr: 'Sélection multi-BL pour facturation groupée',
            titleAr: 'تحديد عدة بونات لدمجها في فاتورة',
            textFr: 'Cochez plusieurs BL d’un même client puis cliquez sur Convertir en Facture.',
            textAr: 'حدّد عدة بونات لنفس العميل لتحويلها إلى فاتورة رسمية واحدة.',
            rect: { x: 18, y: 296, w: 354, h: 184 },
          },
          {
            num: 3,
            titleFr: 'Imprimer A4 / Ticket, Expédier ou Annuler',
            titleAr: 'الطباعة A4 / حراري، الشحن، أو الإلغاء',
            textFr: 'Chaque carte propose l’impression directe, l’envoi colis et l’annulation sécurisée.',
            textAr: 'توفر كل بطاقة أزرار الطباعة المباشرة وتجهيز الشحنة أو الإلغاء.',
            rect: { x: 18, y: 502, w: 354, h: 174 },
            zoom: {
              x: 20,
              y: 560,
              w: 350,
              h: 112,
              captionFr: 'Actions Imprimer, Convertir Facture et Expédier',
              captionAr: 'أزرار الطباعة والتحويل إلى فاتورة والشحن',
            },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-7',
    num: 7,
    navLabelFr: 'Expéditions',
    navLabelAr: 'الشحنات والتوصيل',
    titleFr: 'Expéditions, Transporteurs & Suivi Livraison',
    titleAr: 'إدارة الشحنات وشركات النقل وتتبع التسليم',
    introFr:
      'Suivez l’acheminement de chaque œuvre vendue ou envoyée : choix du transporteur, numéro de suivi, frais, assurance, statut en temps réel et bon d’expédition imprimable.',
    introAr:
      'تتبع إرسال كل قطعة مباعة أو مشحونة: شركة النقل، رقم التتبع، التكاليف، حالة التسليم، وبون الشحن الجاهز للطباعة.',
    highlightsFr: [
      'Création directe depuis l’accueil ou depuis une facture / BL',
      'Statuts visuels : En préparation, Expédiée, En transit, Livrée',
      'Numéro de suivi, poids, nombre de colis et coordonnées destinataire',
      'Impression du bordereau d’expédition bilingue',
    ],
    highlightsAr: [
      'إنشاء مباشر أو انطلاقاً من أي فاتورة أو بون تسليم',
      'حالات واضحة: قيد التحضير، تم الإرسال، في الطريق، تم التسليم',
      'حفظ رقم التتبع والوزن وعدد الطرود وبيانات المستلم',
      'طباعة وصل الشحن الرسمي باللغتين',
    ],
    plates: [
      {
        screenId: '25-shipments',
        titleFr: 'Tableau de suivi & création d’Expédition',
        titleAr: 'متابعة الشحنات وإنشاء إرسالية جديدة',
        subtitleFr: 'Suivez vos colis en cours, mettez à jour les statuts et imprimez le bordereau.',
        subtitleAr: 'راقب الطرود الجارية وحدّث حالة التسليم واطبع بون الشحن.',
        steps: [
          {
            num: 1,
            titleFr: 'Filtres par statut & bouton Nouvel envoi',
            titleAr: 'التصفية حسب الحالة وزر شحنة جديدة',
            textFr: 'Filtrez les expéditions en attente ou en cours et créez un nouvel envoi.',
            textAr: 'صفِّ الشحنات الجارية أو المسلمة وأضف إرسالية جديدة.',
            rect: { x: 18, y: 120, w: 354, h: 124 },
          },
          {
            num: 2,
            titleFr: 'Cartes colis & numéro de suivi',
            titleAr: 'بطاقة الشحنة ورقم التتبع',
            textFr: 'Affiche destinataire, transporteur, code suivi et coût de livraison.',
            textAr: 'تعرض اسم المستلم وشركة النقل ورقم التتبع وتكلفة الشحن.',
            rect: { x: 18, y: 266, w: 354, h: 204 },
          },
          {
            num: 3,
            titleFr: 'Changement de statut & Impression bordereau',
            titleAr: 'تحديث الحالة وطباعة بون التوصيل',
            textFr: 'Passez en statut Livrée en un toucher et imprimez le justificatif.',
            textAr: 'حدّث حالة الطرد إلى «تم التسليم» واطبع وصل الشحن.',
            rect: { x: 18, y: 492, w: 354, h: 180 },
            zoom: {
              x: 20,
              y: 552,
              w: 350,
              h: 110,
              captionFr: 'Boutons Statut Livré et Imprimer bordereau',
              captionAr: 'أزرار تحديث حالة التسليم وطباعة البون',
            },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-8',
    num: 8,
    navLabelFr: 'Codes QR & Scanner',
    navLabelAr: 'رموز QR والماسح الضوئي',
    titleFr: 'Étiquettes QR, Scanner Double Mode & Fiches Numériques',
    titleAr: 'ملصقات QR، الماسح ثنائي الوضع، والملفات الرقمية',
    introFr:
      'Chaque antiquité dispose d’un QR Code unique avec deux vues : une vitrine publique élégante pour le client (avec bouton WhatsApp direct) et une vue Gestion complète pour votre équipe.',
    introAr:
      'لكل تحفة رمز QR فريد بواجهتين: واجهة أنيقة للعميل عند المسح (مع زر واتساب)، وواجهة إدارة داخلية كاملة لفريق العمل.',
    highlightsFr: [
      'Étiquette QR imprimable (Thermique ou A4) avec code série et prix',
      'Scanner caméra mobile + douchette USB/Bluetooth avec Mode Consultation ou Vente POS',
      'Fiche Client publique : photos HD, dimensions, prix et bouton Commander sur WhatsApp',
      'Fiche Gestion : marge, fournisseur, stock, historique complet et vente rapide',
    ],
    highlightsAr: [
      'طباعة ملصق QR مع السعر والرمز على الطابعة الحرارية أو A4',
      'ماسح بالكاميرا أو قارئ الباركود بوضعين: معاينة المعلومات أو بيع فوري',
      'بطاقة العميل العامة: الصور والأبعاد والسعر وزر الطلب عبر واتساب',
      'بطاقة الإدارة: التكلفة والمورد وسجل الحركات والبيع السريع',
    ],
    qrWarningBox: {
      titleFr: 'Conditions obligatoires pour le scan client externe',
      titleAr: 'شروط مهمة لكي يعمل مسح QR لدى الزبون من هاتفه',
      itemsFr: [
        '1. Renseignez une URL publique HTTPS valide dans Paramètres → « URL publique de l’app pour QR » (ex: votre lien GitHub Pages ou serveur public, jamais localhost ni 127.0.0.1).',
        '2. Si vous travaillez en local au magasin sans serveur public, connectez le téléphone au même Wi-Fi LAN et utilisez l’adresse IP locale affichée dans le Centre Sync.',
        '3. Activez la Synchronisation Cloud ou exportez vers l’app publique afin que les dernières fiches ajoutées soient accessibles depuis l’URL du QR.',
      ],
      itemsAr: [
        '1. أدخل رابطاً عاماً بصيغة HTTPS في الإعدادات ← «الرابط العام للتطبيق لرموز QR» (مثال: رابط GitHub Pages وليس localhost).',
        '2. في حال العمل محلياً داخل المتجر بدون إنترنت عام، اربط هاتف الزبون أو الفريق بنفس شبكة Wi-Fi واستخدم عنوان الشبكة المحلية.',
        '3. شغّل المزامنة السحابية أو حدّث النسخة المنشورة حتى تظهر التحف الجديدة فور مسح الكود.',
      ],
    },
    plates: [
      {
        screenId: '26-qr-display',
        titleFr: 'Étiquette QR imprimable du produit',
        titleAr: 'بطاقة وملصق QR الجاهز للطباعة',
        subtitleFr: 'Générez, téléchargez ou imprimez l’étiquette QR à coller sur la pièce.',
        subtitleAr: 'اعرض رمز QR الفريد واحفظه أو اطبعه لإلصاقه على التحفة.',
        steps: [
          {
            num: 1,
            titleFr: 'Aperçu QR Code haute netteté',
            titleAr: 'معاينة رمز QR عالي الوضوح',
            textFr: 'Intègre automatiquement l’URL publique et les données de secours hors-ligne.',
            textAr: 'يدمج الرابط العام وبيانات المعاينة الاحتياطية عند عدم توفر الشبكة.',
            rect: { x: 40, y: 120, w: 310, h: 256 },
          },
          {
            num: 2,
            titleFr: 'Code série, nom & prix sur l’étiquette',
            titleAr: 'الرمز والاسم والسعر على الملصق',
            textFr: 'Affiche le code article et le prix boutique prêts pour l’étiquetage en vitrine.',
            textAr: 'يعرض رمز التحفة واسمها وسعرها للعرض المباشر على القطعة.',
            rect: { x: 24, y: 396, w: 342, h: 118 },
          },
          {
            num: 3,
            titleFr: 'Imprimer étiquette, Télécharger PNG & Copier lien',
            titleAr: 'طباعة الملصق، تنزيل الصورة، أو نسخ الرابط',
            textFr: 'Lancez l’impression sur votre imprimante d’étiquettes ou copiez le lien client.',
            textAr: 'اطبع الملصق مباشرة أو حمّل الصورة أو انسخ رابط المنتج.',
            rect: { x: 24, y: 538, w: 342, h: 146 },
          },
        ],
      },
      {
        screenId: '27-qr-scanner',
        titleFr: 'Scanner QR & Choix du Mode (Consulter / Vendre)',
        titleAr: 'ماسح QR واختيار الوضع (معاينة أو بيع)',
        subtitleFr: 'Choisissez avant ou pendant le scan entre consulter la fiche ou passer en vente.',
        subtitleAr: 'حدّد قبل المسح: فتح ملف المنتج فقط أو خصمه وبيعه مباشرة في الكاشير.',
        quickAction: 'open-qr-scanner',
        steps: [
          {
            num: 1,
            titleFr: 'Sélecteur Mode 1 (Consulter) vs Mode 2 (Vendre)',
            titleAr: 'الوضع 1 (معاينة فقط) مقابل الوضع 2 (بيع فوري)',
            textFr: 'En mode Vendre, chaque QR scanné ouvre immédiatement l’encaissement et déduit le stock.',
            textAr: 'في وضع البيع، يفتح المسح عملية الدفع ويخصم القطعة من المخزون فوراً.',
            rect: { x: 18, y: 118, w: 354, h: 98 },
            zoom: {
              x: 18,
              y: 118,
              w: 354,
              h: 98,
              captionFr: 'Bascule instantanée Consulter / Produit vendu',
              captionAr: 'التبديل بين المعاينة والبيع الفوري بالمسح',
            },
          },
          {
            num: 2,
            titleFr: 'Viseur caméra en direct & photo QR',
            titleAr: 'عدسة الكاميرا أو اختيار صورة QR',
            textFr: 'Pointez la caméra vers l’étiquette ou importez une capture QR depuis votre téléphone.',
            textAr: 'وجّه الكاميرا نحو الملصق أو اختر صورة QR من معرض الهاتف.',
            rect: { x: 34, y: 236, w: 322, h: 266 },
          },
          {
            num: 3,
            titleFr: 'Saisie manuelle ou douchette USB/Bluetooth',
            titleAr: 'الإدخال اليدوي أو قارئ الباركود',
            textFr: 'Collez un code/lien QR ou scannez directement avec votre douchette matérielle.',
            textAr: 'الصق الرمز يدوياً أو استخدم جهاز قارئ الباركود المرتبط.',
            rect: { x: 18, y: 524, w: 354, h: 136 },
          },
        ],
      },
      {
        screenId: '28-digital-client',
        titleFr: 'Fiche Numérique — Interface Client',
        titleAr: 'الملف الرقمي — واجهة الزبون العامة',
        subtitleFr: 'Vue vitrine épurée affichée au client lorsqu’il scanne le QR avec son smartphone.',
        subtitleAr: 'الواجهة الأنيقة التي تظهر للعميل عند مسح الرمز بهاتفه بدون أي أسعار شراء سرية.',
        steps: [
          {
            num: 1,
            titleFr: 'En-tête boutique & statut Disponibilité',
            titleAr: 'رأس المتجر وحالة توفر القطعة',
            textFr: 'Affiche votre logo, le code série et le badge En stock ou Vendue.',
            textAr: 'يعرض شعار متجرك ورمز القطعة وحالتها (متوفرة أو مباعة).',
            rect: { x: 18, y: 104, w: 354, h: 116 },
          },
          {
            num: 2,
            titleFr: 'Photos, prix public & caractéristiques',
            titleAr: 'صور التحفة والسعر العام والمواصفات',
            textFr: 'Aucun prix d’achat ni fournisseur n’apparaît : uniquement les infos commerciales.',
            textAr: 'تظهر الصور والأبعاد وسعر البيع فقط مع إخفاء بيانات الشراء السرية.',
            rect: { x: 18, y: 240, w: 354, h: 274 },
          },
          {
            num: 3,
            titleFr: 'Bouton direct Contacter sur WhatsApp',
            titleAr: 'زر الطلب والاستفسار المباشر عبر واتساب',
            textFr: 'Ouvre WhatsApp avec le code et le nom de la pièce pré-remplis pour le client.',
            textAr: 'يفتح محادثة واتساب مع المتجر متضمنة اسم التحفة ورمزها تلقائياً.',
            rect: { x: 18, y: 536, w: 354, h: 108 },
          },
        ],
      },
      {
        screenId: '29-digital-management',
        titleFr: 'Fiche Numérique — Interface Gestion',
        titleAr: 'الملف الرقمي — واجهة الإدارة الداخلية',
        subtitleFr: 'Vue complète réservée à l’équipe avec coût d’achat, marge, historique et vente.',
        subtitleAr: 'الواجهة الداخلية الكاملة للفريق مع التكلفة والمورد وسجل المبيعات.',
        steps: [
          {
            num: 1,
            titleFr: 'Bascule Vue Client / Vue Gestion',
            titleAr: 'التبديل بين عرض الزبون وعرض الإدارة',
            textFr: 'Passez en un clic de l’aperçu client à la fiche complète interne.',
            textAr: 'تنقّل بسهولة بين واجهة الزبون ولوحة المعلومات الإدارية.',
            rect: { x: 18, y: 112, w: 354, h: 78 },
          },
          {
            num: 2,
            titleFr: 'Prix d’achat, marge & fournisseur',
            titleAr: 'سعر الشراء وهامش الربح والمورد',
            textFr: 'Consultez la rentabilité exacte de l’article et son dépôt d’affectation.',
            textAr: 'اطّلع على التكلفة الحقيقية وصافي الربح المتوقع واسم المورد.',
            rect: { x: 18, y: 210, w: 354, h: 216 },
          },
          {
            num: 3,
            titleFr: 'Vente rapide POS & Journal de mouvements',
            titleAr: 'البيع السريع وسجل حركات القطعة',
            textFr: 'Encaissez directement depuis la fiche ou consultez toutes les factures liées.',
            textAr: 'نفّذ عملية بيع سريعة أو راجع جميع الفواتير والعمليات المرتبطة.',
            rect: { x: 18, y: 448, w: 354, h: 214 },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-9',
    num: 9,
    navLabelFr: 'Clients & Ventes',
    navLabelAr: 'العملاء والمبيعات',
    titleFr: 'Clients, Portefeuille Crédit, Achats & Galerie',
    titleAr: 'ملفات العملاء، الرصيد الائتماني، المشتريات والمعرض',
    introFr:
      'Suivez votre portefeuille clients (Vendeurs, Amateurs, Réguliers) : lancez WhatsApp en 1 clic, enregistrez avances et crédits, conservez leurs photos d’archives et exportez vers Excel.',
    introAr:
      'أدر قاعدة عملائك (بائع، هاوٍ، عميل دائم): تواصل عبر واتساب بضغطة زر، تتبع الديون والدفعات، واحفظ معرض صور وفيديوهات كل عميل.',
    highlightsFr: [
      'Annuaire clients filtrable par catégorie (Vendeur, Amateur, Client régulier)',
      'Liens directs WhatsApp, Facebook, Instagram et site web',
      'Onglet Achats & Crédit : suivi du solde dû, plafonds et versements',
      'Galerie photo/vidéo dédiée par client + export Excel individuel ou global',
    ],
    highlightsAr: [
      'تصنيف العملاء حسب الفئة مع بحث فوري بالاسم أو الهاتف أو المدينة',
      'فتح واتساب أو صفحات فيسبوك وإنستغرام والموقع بلمسة واحدة',
      'تتبع رصيد الدين والسقف الائتماني وسجل الدفعات',
      'معرض صور وفيديوهات خاص بكل عميل مع تصدير Excel',
    ],
    plates: [
      {
        screenId: '30-customers',
        titleFr: 'Répertoire Clients & Indicateurs',
        titleAr: 'قائمة العملاء وإحصائيات المبيعات',
        subtitleFr: 'Recherchez un client, créez une fiche ou exportez la liste Excel.',
        subtitleAr: 'ابحث عن أي عميل، أضف عميلاً جديداً، أو صدّر القائمة إلى Excel.',
        steps: [
          {
            num: 1,
            titleFr: 'Statistiques & Filtres catégories',
            titleAr: 'ملخص العملاء وفلاتر التصنيف',
            textFr: 'Affiche le nombre total de clients, achats enregistrés et chiffre d’affaires.',
            textAr: 'يعرض إجمالي العملاء وقيمة مشترياتهم وتصنيفهم.',
            rect: { x: 18, y: 118, w: 354, h: 158 },
          },
          {
            num: 2,
            titleFr: 'Cartes clients & actions WhatsApp / Galerie',
            titleAr: 'بطاقات العملاء وروابط واتساب والمعرض',
            textFr: 'Touchez le téléphone pour ouvrir WhatsApp ou ouvrez directement son dossier complet.',
            textAr: 'اضغط على رقم الهاتف لفتح واتساب مباشرة أو اعرض تفاصيل العميل.',
            rect: { x: 18, y: 296, w: 354, h: 364 },
          },
        ],
      },
      {
        screenId: '31-customer-detail',
        titleFr: 'Dossier Client (Achats, Crédit & Galerie)',
        titleAr: 'الملف الشخصي للعميل (المشتريات، الائتمان، المعرض)',
        subtitleFr: 'Historique complet des achats, mouvements crédit/avance et galerie médias.',
        subtitleAr: 'استعرض المشتريات المسجلة وسجل الديون والدفعات ومعرض الصور الخاص به.',
        steps: [
          {
            num: 1,
            titleFr: 'Coordonnées, Réseaux & Export Excel client',
            titleAr: 'بيانات التواصل والروابط وتصدير Excel',
            textFr: 'Regroupe WhatsApp, réseaux sociaux, ville et bouton d’export individuel.',
            textAr: 'يجمع الهاتف وروابط التواصل وزر تصدير سجل العميل منفرداً.',
            rect: { x: 18, y: 110, w: 354, h: 152 },
          },
          {
            num: 2,
            titleFr: 'Onglets Achats / Galerie / Portefeuille Crédit',
            titleAr: 'تبويبات المشتريات والمعرض ومحفظة الائتمان',
            textFr: 'Suivez les avances reçues, factures impayées et plafond d’alerte crédit.',
            textAr: 'تنقّل بين سجل المشتريات والصور وتتبع الديون المتبقية.',
            rect: { x: 18, y: 280, w: 354, h: 110 },
          },
          {
            num: 3,
            titleFr: 'Liste des transactions & ajout rapide',
            titleAr: 'قائمة العمليات وإضافة دفعة أو شراء',
            textFr: 'Enregistrez une nouvelle acquisition ou un versement en espèces/chèque.',
            textAr: 'أضف عملية شراء جديدة أو سجّل دفعة مالية للعميل.',
            rect: { x: 18, y: 412, w: 354, h: 254 },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-10',
    num: 10,
    navLabelFr: 'Fournisseurs',
    navLabelAr: 'الموردون والمشتريات',
    titleFr: 'Fournisseurs, Bons de Commande & Réceptions',
    titleAr: 'الموردون وبونات الطلب والاستلام',
    introFr:
      'Centralisez vos vendeurs d’antiquités, artisans et brocanteurs : suivez vos achats, créez des Bons de Commande (BC), réceptionnez en stock avec BE et archivez leur galerie.',
    introAr:
      'أدر قاعدة الموردين والحرفيين: تتبع المشتريات، أنشئ بونات الطلب (BC) وبونات الاستلام، واحفظ معرض صور أعمال كل مورد.',
    highlightsFr: [
      'Fiches fournisseurs classées (Marchand, Brocanteur, Artisan, Particulier)',
      'Suivi des sommes dépensées et règlements effectués',
      'Lien avec les Bons de Commande (BC) et Bons d’Entrée (BE)',
      'Galerie photos/vidéos des pièces proposées + export Excel',
    ],
    highlightsAr: [
      'تصنيف الموردين (تاجر، حرفي، جامع تحف، أفراد) مع تواصل مباشر',
      'حساب إجمالي المشتريات والمبالغ المدفوعة والمتبقية',
      'تكامل مع بونات الطلب (BC) وبونات الإدخال (BE)',
      'معرض خاص بصور ومقترحات كل مورد وتصدير Excel',
    ],
    plates: [
      {
        screenId: '32-suppliers',
        titleFr: 'Répertoire Fournisseurs & Achats',
        titleAr: 'قائمة الموردين وإحصائيات الشراء',
        subtitleFr: 'Retrouvez vos fournisseurs, accédez aux BC/BE et exportez vers Excel.',
        subtitleAr: 'ابحث عن الموردين وافتح بونات الشراء أو صدّر جدول الموردين.',
        steps: [
          {
            num: 1,
            titleFr: 'Totaux Fournisseurs & Dépenses cumulées',
            titleAr: 'إجمالي الموردين ومبالغ الشراء',
            textFr: 'Affiche le nombre de partenaires, achats enregistrés et montant total engagé.',
            textAr: 'يعرض عدد الموردين وإجمالي المشتريات المسجلة معهم.',
            rect: { x: 18, y: 118, w: 354, h: 158 },
          },
          {
            num: 2,
            titleFr: 'Fiches fournisseurs & bouton Nouveau',
            titleAr: 'بطاقات الموردين وإضافة مورد جديد',
            textFr: 'Contactez par WhatsApp, ouvrez les détails ou créez un nouveau fournisseur.',
            textAr: 'تواصل عبر واتساب أو افتح الملف الكامل لكل مورد.',
            rect: { x: 18, y: 296, w: 354, h: 364 },
          },
        ],
      },
      {
        screenId: '33-supplier-detail',
        titleFr: 'Dossier Fournisseur & Galerie achats',
        titleAr: 'ملف المورد وسجل المشتريات والمعرض',
        subtitleFr: 'Enregistrez les achats effectués, règlements et photos d’articles proposés.',
        subtitleAr: 'سجّل مشترياتك من المورد والدفعات ومعرض الصور المرفقة.',
        steps: [
          {
            num: 1,
            titleFr: 'En-tête fournisseur & liens directs',
            titleAr: 'معلومات المورد وروابط التواصل',
            textFr: 'Affiche téléphone WhatsApp, spécialité et bouton d’export Excel individuel.',
            textAr: 'يعرض رقم الهاتف وزر واتساب وتصدير سجل المورد.',
            rect: { x: 18, y: 110, w: 354, h: 152 },
          },
          {
            num: 2,
            titleFr: 'Historique achats, BC/BE & Galerie',
            titleAr: 'تبويبات سجل الشراء والمعرض',
            textFr: 'Basculez entre la liste des achats chiffrés et la galerie d’articles.',
            textAr: 'راجع عمليات الشراء المسجلة أو صوّر البضائع في معرض المورد.',
            rect: { x: 18, y: 280, w: 354, h: 380 },
          },
        ],
      },
    ],
  },
  {
    id: 'chap-11',
    num: 11,
    navLabelFr: 'Rapports & Calculatrice',
    navLabelAr: 'التقارير والآلة الحاسبة',
    titleFr: 'Rapports PDF / Impression & Calculatrice Convertisseur',
    titleAr: 'التقارير والطباعة والآلة الحاسبة المحوّلة للعملات',
    introFr:
      'Générez des états professionnels imprimables ou PDF (Inventaire, Ventes, Bénéfices, Clients, Fournisseurs, Fiche unitaire) et utilisez la calculatrice intégrée avec conversion instantanée MAD · EUR · USD.',
    introAr:
      'أصدر تقارير احترافية للطباعة أو بصيغة PDF (المخزون، المبيعات، الأرباح، العملاء، الموردين) واستخدم الآلة الحاسبة مع التحويل الفوري بين العملات.',
    highlightsFr: [
      'Centre d’impression multi-états filtrable par date, dépôt, client ou catégorie',
      'Export direct PDF, impression système ou partage mobile natif',
      'Calculatrice boutique tactile avec pourcentages (%) et remises rapides',
      'Conversion instantanée MAD ⇄ EUR ⇄ USD + historique des calculs',
    ],
    highlightsAr: [
      'مركز تقارير متكامل قابل للتصفية حسب التاريخ أو المستودع أو الفئة',
      'حفظ فوري بصيغة PDF أو طباعة مباشرة أو مشاركة',
      'آلة حاسبة عملية تدعم حساب النسب المئوية والخصومات',
      'تحويل لحظي بين الدرهم والأورو والدولار مع سجل للعمليات',
    ],
    plates: [
      {
        screenId: '34-reports',
        titleFr: 'Centre de Rapports & Impression PDF',
        titleAr: 'مركز التقارير والطباعة بصيغة PDF',
        subtitleFr: 'Choisissez le type de rapport, appliquez vos filtres et exportez en PDF.',
        subtitleAr: 'اختر نوع التقرير وحدّد الفلاتر ثم اطبع أو صدّر ملف PDF مباشرة.',
        quickAction: 'open-reports',
        steps: [
          {
            num: 1,
            titleFr: 'Choix du type de rapport',
            titleAr: 'اختيار نوع التقرير المطلوب',
            textFr: 'Inventaire valorisé, Ventes & marges, Factures cumulées, Clients ou Fournisseurs.',
            textAr: 'تقرير المخزون، المبيعات والأرباح، الفواتير المجمعة، العملاء أو الموردين.',
            rect: { x: 18, y: 120, w: 354, h: 174 },
          },
          {
            num: 2,
            titleFr: 'Filtres période, entrepôt & catégorie',
            titleAr: 'فلاتر الفترة الزمنية والمستودع والفئة',
            textFr: 'Affinez l’état comptable exactement sur la période ou la famille souhaitée.',
            textAr: 'حدّد تاريخ البداية والنهاية أو اختر مخزناً أو فئة معينة.',
            rect: { x: 18, y: 314, w: 354, h: 184 },
          },
          {
            num: 3,
            titleFr: 'Aperçu & Boutons Imprimer / Exporter PDF',
            titleAr: 'المعاينة وأزرار الطباعة وحفظ PDF',
            textFr: 'Prévisualisez les totaux puis imprimez en A4 ou téléchargez le PDF.',
            textAr: 'عاين الأرقام الإجمالية ثم اطبع الورقة أو صدّر ملف PDF.',
            rect: { x: 18, y: 520, w: 354, h: 146 },
          },
        ],
      },
      {
        screenId: '35-calculator',
        titleFr: 'Calculatrice Boutique & Convertisseur Devises',
        titleAr: 'الآلة الحاسبة وتحويل العملات الفوري',
        subtitleFr: 'Calculez prix nets et remises (%) avec équivalent simultané MAD / EUR / USD.',
        subtitleAr: 'احسب الأسعار والخصومات مع عرض المعادل الفوري بالدرهم والأورو والدولار.',
        quickAction: 'open-calculator',
        steps: [
          {
            num: 1,
            titleFr: 'Écran de calcul & conversion en direct',
            titleAr: 'شاشة النتيجة والتحويل المتزامن',
            textFr: 'Affiche simultanément le résultat converti en MAD, EUR et USD.',
            textAr: 'تعرض النتيجة ومقابلها الفوري بالعملات الثلاث في نفس الوقت.',
            rect: { x: 20, y: 118, w: 350, h: 146 },
            zoom: {
              x: 20,
              y: 118,
              w: 350,
              h: 144,
              captionFr: 'Conversion instantanée MAD · EUR · USD + Copier',
              captionAr: 'التحويل الفوري للعملات وزر نسخ النتيجة',
            },
          },
          {
            num: 2,
            titleFr: 'Pavé numérique & touche remise (%)',
            titleAr: 'لوحة المفاتيح وزر النسبة المئوية (%)',
            textFr: 'Exécutez rapidement un rabais (ex. 1200 − 15 % = 1020).',
            textAr: 'احسب الخصومات بسرعة (مثال: 1200 − 15% = 1020).',
            rect: { x: 20, y: 286, w: 350, h: 274 },
          },
          {
            num: 3,
            titleFr: 'Historique des derniers calculs',
            titleAr: 'سجل العمليات الحسابية الأخيرة',
            textFr: 'Retrouvez et réutilisez vos calculs récents sans tout retaper.',
            textAr: 'راجع العمليات السابقة وانسخ نتائجها بسهولة.',
            rect: { x: 20, y: 580, w: 350, h: 116 },
          },
        ],
      },
    ],
  },
];

export const GUIDE_FAQ_ITEMS: GuideFaqItem[] = [
  {
    id: 'faq-qr-client',
    category: 'qr',
    questionFr: 'Pourquoi le client ne voit pas la fiche quand il scanne le QR Code avec son téléphone ?',
    questionAr: 'لماذا لا تفتح بطاقة المنتج عندما يمسح الزبون رمز QR بهاتفه؟',
    answerFr:
      'Un QR Code imprimé contient un lien web. S’il pointe vers une adresse locale (localhost ou 127.0.0.1), le téléphone d’un client externe ne peut pas joindre votre ordinateur. Il faut configurer une URL publique HTTPS et publier/synchroniser vos données.',
    answerAr:
      'يحتوي رمز QR المطبوع على رابط ويب. إذا كان يشير إلى عنوان محلي (localhost أو 127.0.0.1) فلن يتمكن هاتف الزبون من فتحه. يجب ضبط الرابط العام HTTPS ومزامنة البيانات.',
    bulletsFr: [
      'Ouvrez Paramètres → URL publique de l’app pour QR et saisissez votre lien HTTPS (ex. GitHub Pages).',
      'Synchronisez vos fiches vers le Cloud ou exportez l’application vers votre hébergement public.',
      'Au magasin sur le même Wi-Fi, utilisez plutôt l’adresse IP locale du Centre de Synchronisation.',
    ],
    bulletsAr: [
      'افتح الإعدادات ← الرابط العام للتطبيق وأدخل رابط HTTPS الصحيح (مثل GitHub Pages).',
      'نفّذ المزامنة السحابية حتى تصبح التحف الجديدة متاحة عبر الإنترنت.',
      'داخل المتجر بدون إنترنت عام، استخدم عنوان Wi-Fi المحلي من مركز المزامنة.',
    ],
    linkedChapterId: 'chap-8',
    linkedPlateId: '28-digital-client',
    quickAction: 'open-qr-scanner',
  },
  {
    id: 'faq-add-photo',
    category: 'inventory',
    questionFr: 'Comment ajouter rapidement un nouvel article avec plusieurs photos ou une vidéo ?',
    questionAr: 'كيف أضيف تحفة جديدة بسرعة مع عدة صور أو مقطع فيديو؟',
    answerFr:
      'Utilisez le module Nouvel article : vous pouvez photographier directement la pièce depuis le téléphone ou le PC, ou importer plusieurs médias qui seront compressés automatiquement.',
    answerAr:
      'من بوابة «إضافة منتج»، يمكنك التصوير المباشر بالكاميرا أو استيراد عدة صور وفيديو ليتم ضغطها وحفظها مع توليد رمز القطعة تلقائياً.',
    bulletsFr: [
      'Touchez Nouvel article sur l’écran d’accueil.',
      'Appuyez sur Caméra (Photo / Vidéo) pour filmer sur place ou Importer pour choisir plusieurs fichiers.',
      'Complétez nom, dimensions et prix de vente puis validez : le code série et le QR sont créés automatiquement.',
    ],
    bulletsAr: [
      'اضغط على «إضافة منتج» من الشاشة الرئيسية.',
      'اختر «الكاميرا» للتصوير المباشر أو «استيراد» لإضافة عدة صور من الهاتف.',
      'أدخل الاسم والأبعاد وسعر البيع واضغط «حفظ» لتوليد الرمز وكود QR تلقائياً.',
    ],
    linkedChapterId: 'chap-4',
    linkedPlateId: '17-product-form-top',
    quickAction: 'add-product',
  },
  {
    id: 'faq-license-trial',
    category: 'security',
    questionFr: 'Que se passe-t-il à la fin de l’essai gratuit et comment activer un code LIC1 ?',
    questionAr: 'ماذا يحدث عند انتهاء فترة التجربة المجانية وكيف أفعّل كود LIC1؟',
    answerFr:
      'À l’expiration de l’essai, vos données restent 100 % conservées mais l’application passe en lecture seule jusqu’à l’activation d’un code LIC1 hors-ligne ou d’une licence en ligne.',
    answerAr:
      'بعد انتهاء التجربة تبقى بياناتك محفوظة بالكامل لكن يتحول التطبيق إلى وضع القراءة فقط حتى تدخل كود التفعيل LIC1 أو تجدّد عبر الإنترنت.',
    bulletsFr: [
      'Ouvrez la bannière Licence ou Paramètres → Licence & Activation.',
      'Copiez votre Install ID et transmettez-le à votre revendeur.',
      'Collez le code reçu commençant par LIC1... et appuyez sur Activer (fonctionne même sans Internet).',
    ],
    bulletsAr: [
      'افتح نافذة الترخيص من الشريط العلوي أو من الإعدادات.',
      'انسخ معرّف التثبيت (Install ID) وأرسله للبائع.',
      'ألصق كود LIC1 واضغط «تفعيل» ليعمل التطبيق فوراً حتى بدون إنترنت.',
    ],
    linkedChapterId: 'chap-2',
    linkedPlateId: '11-license-modal',
    quickAction: 'open-settings',
  },
  {
    id: 'faq-admin-recovery',
    category: 'security',
    questionFr: 'Mot de passe Administrateur oublié : comment récupérer l’accès sans perdre les données ?',
    questionAr: 'نسيت كلمة مرور المدير: كيف أستعيد الوصول دون فقدان أي بيانات؟',
    answerFr:
      'Trois méthodes sécurisées sont intégrées dès l’écran de connexion : votre question secrète, la clé hors-ligne GAREC-... ou un défi chiffré validé par le vendeur.',
    answerAr:
      'تتوفر ثلاث طرق آمنة في شاشة الدخول: الإجابة عن سؤال الأمان، أو إدخال مفتاح الاسترجاع GAREC، أو رمز التحدي الموقّع من الدعم.',
    bulletsFr: [
      'Cliquez sur « Mot de passe oublié ? » sous le formulaire de connexion Admin.',
      'Répondez à votre question secrète ou collez votre clé de récupération GAREC.',
      'Définissez un nouveau mot de passe : tout votre inventaire et vos ventes restent intacts.',
    ],
    bulletsAr: [
      'اضغط على «نسيت كلمة المرور؟» في شاشة الدخول.',
      'أجب عن سؤال الأمان أو أدخل مفتاح الاسترداد الاحتياطي.',
      'اختر كلمة مرور جديدة وسيبقى المخزون والفواتير سليمة بالكامل.',
    ],
    linkedChapterId: 'chap-1',
    linkedPlateId: '02-login-recovery',
    quickAction: 'open-settings',
  },
  {
    id: 'faq-multi-sync',
    category: 'sync',
    questionFr: 'Comment synchroniser PC, Android et iPhone sans écraser les nouvelles ventes ?',
    questionAr: 'كيف أزامن الحاسوب والهاتف (أندرويد وآيفون) بدون مسح المبيعات الجديدة؟',
    answerFr:
      'Le moteur de synchronisation compare chaque enregistrement par horodatage et fusionne les deux appareils sans écrasement destructif, soit via GitHub Cloud chiffré, soit en Wi-Fi LAN local ou par archive ZIP.',
    answerAr:
      'يقوم محرك المزامنة بمقارنة توقيت كل سجل ودمج التعديلات من الجانبين بدون حذف الإضافات الحديثة، سواء عبر السحابة المشفرة أو Wi-Fi المتجر أو ملف ZIP.',
    bulletsFr: [
      'Ouvrez le Centre Sync (ou Paramètres → Sync) et configurez GitHub chiffré ou le mode Wi-Fi LAN.',
      'Sur le 2e appareil, scannez simplement le QR Code GASYNC1 affiché sur le 1er appareil.',
      'Appuyez sur « Synchroniser maintenant » : les produits, clients et factures récents sont fusionnés des deux côtés.',
    ],
    bulletsAr: [
      'افتح مركز المزامنة واضبط السحابة المشفرة أو خادم Wi-Fi المحلي على الحاسوب.',
      'على الهاتف الثاني، امسح رمز QR الخاص بالربط التلقائي.',
      'اضغط «مزامنة الآن» ليتم دمج المنتجات والعملاء والفواتير بأمان.',
    ],
    linkedChapterId: 'chap-2',
    linkedPlateId: '07-sync-center',
    quickAction: 'open-settings',
  },
  {
    id: 'faq-pos-bl',
    category: 'caisse',
    questionFr: 'Comment encaisser une vente rapide et transformer des Bons de Livraison (BL) en Facture ?',
    questionAr: 'كيف أسجل عملية بيع في الكاشير وأحوّل بونات التسليم (BL) إلى فاتورة؟',
    answerFr:
      'Depuis la Caisse POS, scannez ou sélectionnez les pièces, choisissez BL ou Facture et validez le paiement. Les BL d’un même client peuvent ensuite être convertis en une seule Facture officielle.',
    answerAr:
      'من نقطة البيع أضف التحف واختر بون تسليم أو فاتورة ثم أكّد الدفع. ويمكنك لاحقاً تجميع عدة بونات تسليم لنفس العميل وتحويلها إلى فاتورة رسمية واحدة.',
    bulletsFr: [
      'Ouvrez Caisse POS, sélectionnez BL ou Facture et ajoutez les articles au panier.',
      'Choisissez Espèces, Carte, Chèque ou Mixte et confirmez pour déduire le stock.',
      'Dans l’onglet Factures & BL, cochez un ou plusieurs BL et cliquez sur Convertir en Facture.',
    ],
    bulletsAr: [
      'افتح الكاشير، اختر نوع الوثيقة (BL أو فاتورة) وأضف المنتجات للسلة.',
      'حدّد وسيلة الدفع واضغط تأكيد ليتم خصم الكمية تلقائياً.',
      'من قائمة الفواتير وBL حدّد البونات المطلوبة واضغط «تحويل إلى فاتورة».',
    ],
    linkedChapterId: 'chap-5',
    linkedPlateId: '21-caisse-payment',
    quickAction: 'open-caisse',
  },
  {
    id: 'faq-bs-shipments',
    category: 'inventory',
    questionFr: 'Quelle est la différence entre un Bon de Sortie (BS) et une Expédition ?',
    questionAr: 'ما الفرق بين بون الإخراج (BS) والشحنات (Expéditions)؟',
    answerFr:
      'Le Bon de Sortie (BS) sert aux mouvements internes, prêts, restaurations ou transferts d’entrepôt. Le module Expéditions gère l’envoi postal/transporteur au client avec numéro de suivi et statut de livraison.',
    answerAr:
      'يُستخدم بون الإخراج (BS) للتحويل بين المخازن أو الإرسال للورشة والمعارض، بينما تتابع الشحنات إرسال الطرود للعملاء مع شركة النقل ورقم التتبع وحالة التسليم.',
    bulletsFr: [
      'Utilisez Bons de Sortie depuis Inventaire pour tracer une sortie provisoire ou un transfert interne.',
      'Utilisez Expéditions depuis l’Accueil (ou directement depuis une facture/BL) pour suivre les colis clients.',
    ],
    bulletsAr: [
      'استخدم «بونات الإخراج BS» من صفحة المخزون لتوثيق التحويلات أو الصيانة.',
      'استخدم «الشحنات» من الرئيسية أو من الفاتورة لمتابعة طرود الزبائن وأرقام التتبع.',
    ],
    linkedChapterId: 'chap-7',
    linkedPlateId: '25-shipments',
  },
  {
    id: 'faq-reports-calc',
    category: 'general',
    questionFr: 'Comment imprimer un rapport PDF mensuel ou convertir rapidement un prix en EUR/USD ?',
    questionAr: 'كيف أطبع تقريراً شهرياً بصيغة PDF أو أحوّل سعراً سريعاً للأورو والدولار؟',
    answerFr:
      'Le module Rapports génère vos états PDF filtrés par date et dépôt. La Calculatrice intégrée affiche en temps réel l’équivalent exact de tout calcul en MAD, EUR et USD.',
    answerAr:
      'يتيح مركز التقارير تصدير كشوفات PDF مفلترة بالتاريخ والمستودع، كما تعرض الآلة الحاسبة التحويل الفوري بين الدرهم والأورو والدولار.',
    bulletsFr: [
      'Ouvrez Rapports, choisissez Inventaire, Ventes ou Clients, réglez les dates et cliquez sur Exporter PDF.',
      'Ouvrez Calculatrice depuis l’accueil pour calculer remises (%) et voir la conversion MAD / EUR / USD.',
    ],
    bulletsAr: [
      'افتح «التقارير»، اختر نوع التقرير وحدد الفترة الزمنية ثم اضغط طباعة أو PDF.',
      'افتح «الآلة الحاسبة» لحساب الخصومات ورؤية التحويل الفوري بين العملات.',
    ],
    linkedChapterId: 'chap-11',
    linkedPlateId: '34-reports',
    quickAction: 'open-reports',
  },
];
