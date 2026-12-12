import type { Language, Product, ProductHistoryEvent, Warehouse } from '../types';

export interface BilingualTextPayload {
  name?: string;
  nameFr?: string;
  nameAr?: string;
  description?: string;
  descriptionFr?: string;
  descriptionAr?: string;
  category?: string;
  categoryFr?: string;
  categoryAr?: string;
  color?: string;
  colorFr?: string;
  colorAr?: string;
}

export function containsArabicScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

// Exact curated bilingual pairs for seeded items, common antique names, descriptions, categories, colors, and locations
const EXACT_FR_TO_AR: Record<string, string> = {
  // Seeded product names
  'lanterne fassi en cuivre cisélé': 'فانوس فاسي من النحاس المنقوش',
  'coffre berbère en bois de cèdre sculpté': 'صندوق أمازيغي من خشب الأرز المنحوت',
  'plat ancien en céramique de fès': 'طبق أثري من خزف فاس التقليدي',
  'service à thé royal en argent ciselé': 'طقم شاي ملكي من الفضة المنقوشة',
  // Seeded product descriptions
  "lanterne octogonale ancienne en laiton et cuivre ajouré à motifs géométriques traditionnels de fès, patine authentique d'époque.":
    'فانوس مثمن أثري من النحاس الأصفر والأحمر المخرم بزخارف هندسية فاسية تقليدية مع بريق عتيق أصيل.',
  'coffre de mariage ancien du moyen-atlas en bois de cèdre massif sculpté à la main, ferrures et moraillon en laiton oxydé.':
    'صندوق عروس أثري من الأطلس المتوسط مصنوع من خشب الأرز الصلب المنحوت يدوياً مع زخارف وأقفال نحاسية عتيقة.',
  'grand plat décoratif ancien de fès émaillé vert émeraude et bleu de cobalt, motif floral étoilé peint à la main.':
    'طبق خزفي فاسي كبير للزينة مطلي باللون الأخضر الزمردي والأزرق الكوبالت، بزخارف نجمية وزهرية مرسومة يدوياً.',
  "théière ancienne gravée à la main sur plateau circulaire ciselé en maillechort argenté, accompagnée de son sucrier d'époque.":
    'براد شاي أثري منقوش يدوياً على صينية دائرية فضية مزخرفة، مرفق بسكرية أثرية متناسقة.',
  // Seeded suppliers & warehouses
  'atelier dinanderie fès': 'ورشة النحاس التقليدي فاس',
  'artisanat moyen-atlas': 'صناعة تقليدية الأطلس المتوسط',
  'poterie traditionnelle fès': 'فخار فاس التقليدي',
  'orfèvrerie bab guissa': 'صياغة باب الكيسة',
  'magasin principal': 'المتجر الرئيسي',
  'dépôt principal': 'المستودع الرئيسي',
  'fès': 'فاس',
  'fes': 'فاس',
  'marrakech': 'مراكش',
  'rabat': 'الرباط',
  'casablanca': 'الدار البيضاء',
  'tanger': 'طنجة',
  'meknès': 'مكناس',
  'essaouira': 'الصويرة',
  'agadir': 'أكادير',
  // Categories
  'luminaire': 'إنارة',
  'luminaires': 'إنارة',
  'mobilier': 'أثاث',
  'meuble': 'أثاث',
  'meubles': 'أثاث',
  'céramique': 'خزف',
  'poterie': 'فخار',
  'argenterie': 'فضيات',
  'service à thé': 'أطقم الشاي',
  'tapis': 'زرابي',
  'bijoux': 'مجوهرات',
  'cuivre': 'نحاسيات',
  'dinanderie': 'نحاسيات تقليدية',
  'bois': 'خشبيات',
  'décoration': 'ديكور',
  'textile': 'منسوجات',
  'verrerie': 'زجاجيات',
  'artisanat': 'صناعة تقليدية',
  'antiquité': 'تحف أثرية',
  'antiquités': 'تحف أثرية',
  'divers': 'متنوعات',
  // Colors
  'blanc': 'أبيض',
  'blanche': 'بيضاء',
  'noir': 'أسود',
  'noire': 'سوداء',
  'bleu': 'أزرق',
  'bleue': 'زرقاء',
  'bleu de fès': 'أزرق فاسي',
  'bleu cobalt': 'أزرق كوبالت',
  'vert': 'أخضر',
  'verte': 'خضراء',
  'vert émeraude': 'أخضر زمردي',
  'vert émeraude & bleu': 'أخضر زمردي وأزرق',
  'rouge': 'أحمر',
  'doré': 'ذهبي',
  'dorée': 'ذهبية',
  'or': 'ذهبي',
  'argenté': 'فضي',
  'argentée': 'فضية',
  'argent': 'فضي',
  'cuivré': 'نحاسي',
  'bronze': 'برونزي',
  'laiton': 'نحاس أصفر',
  'marron': 'بني',
  'bois naturel': 'بني خشبي طبيعي',
  'beige': 'بيج',
  'jaune': 'أصفر',
  'orange': 'برتقالي',
  'gris': 'رمادي',
  'turquoise': 'فيروزي',
  'bordeaux': 'عنابي',
  'ivoire': 'عاجي',
  'multicolore': 'متعدد الألوان',
};

const EXACT_AR_TO_FR: Record<string, string> = Object.fromEntries(
  Object.entries(EXACT_FR_TO_AR).map(([fr, ar]) => [ar.trim(), capitalizeFr(fr)])
);

const EXACT_FR_TO_EN: Record<string, string> = {
  // Seeded product names
  'lanterne fassi en cuivre cisélé': 'Chiseled Copper Fassi Lantern',
  'coffre berbère en bois de cèdre sculpté': 'Carved Cedarwood Berber Chest',
  'plat ancien en céramique de fès': 'Antique Fez Ceramic Plate',
  'service à thé royal en argent ciselé': 'Chiseled Silver Royal Tea Service',
  // Seeded product descriptions
  "lanterne octogonale ancienne en laiton et cuivre ajouré à motifs géométriques traditionnels de fès, patine authentique d'époque.":
    'Antique octagonal brass and pierced copper lantern with traditional Fez geometric motifs and authentic period patina.',
  'coffre de mariage ancien du moyen-atlas en bois de cèdre massif sculpté à la main, ferrures et moraillon en laiton oxydé.':
    'Antique Middle Atlas wedding chest in hand-carved solid cedarwood with oxidized brass hardware and clasp.',
  'grand plat décoratif ancien de fès émaillé vert émeraude et bleu de cobalt, motif floral étoilé peint à la main.':
    'Large antique decorative Fez plate glazed in emerald green and cobalt blue with hand-painted star floral motif.',
  "théière ancienne gravée à la main sur plateau circulaire ciselé en maillechort argenté, accompagnée de son sucrier d'époque.":
    'Antique hand-engraved teapot on a chiseled circular silver-plated nickel-silver tray, accompanied by its matching period sugar bowl.',
  // Seeded suppliers & warehouses
  'atelier dinanderie fès': 'Fez Brassware Workshop',
  'artisanat moyen-atlas': 'Middle Atlas Craftsmanship',
  'poterie traditionnelle fès': 'Traditional Fez Pottery',
  'orfèvrerie bab guissa': 'Bab Guissa Silversmith',
  'magasin principal': 'Main Store',
  'dépôt principal': 'Main Warehouse',
  'fès': 'Fez',
  'fes': 'Fez',
  'marrakech': 'Marrakech',
  'rabat': 'Rabat',
  'casablanca': 'Casablanca',
  'tanger': 'Tangier',
  'meknès': 'Meknes',
  'essaouira': 'Essaouira',
  'agadir': 'Agadir',
  // Categories
  'luminaire': 'Lighting',
  'luminaires': 'Lighting',
  'mobilier': 'Furniture',
  'meuble': 'Furniture',
  'meubles': 'Furniture',
  'céramique': 'Ceramics',
  'poterie': 'Pottery',
  'argenterie': 'Silverware',
  'service à thé': 'Tea Sets',
  'tapis': 'Rugs & Carpets',
  'bijoux': 'Jewelry',
  'cuivre': 'Copperware',
  'dinanderie': 'Traditional Brassware',
  'bois': 'Woodwork',
  'décoration': 'Decoration',
  'textile': 'Textiles',
  'verrerie': 'Glassware',
  'artisanat': 'Handicrafts',
  'antiquité': 'Antiques',
  'antiquités': 'Antiques',
  'divers': 'Miscellaneous',
  // Colors
  'blanc': 'White',
  'blanche': 'White',
  'noir': 'Black',
  'noire': 'Black',
  'bleu': 'Blue',
  'bleue': 'Blue',
  'bleu de fès': 'Fez Blue',
  'bleu cobalt': 'Cobalt Blue',
  'vert': 'Green',
  'verte': 'Green',
  'vert émeraude': 'Emerald Green',
  'vert émeraude & bleu': 'Emerald Green & Blue',
  'rouge': 'Red',
  'doré': 'Gold',
  'dorée': 'Gold',
  'or': 'Gold',
  'argenté': 'Silver',
  'argentée': 'Silver',
  'argent': 'Silver',
  'cuivré': 'Copper',
  'bronze': 'Bronze',
  'laiton': 'Brass',
  'marron': 'Brown',
  'bois naturel': 'Natural Wood',
  'beige': 'Beige',
  'jaune': 'Yellow',
  'orange': 'Orange',
  'gris': 'Gray',
  'turquoise': 'Turquoise',
  'bordeaux': 'Burgundy',
  'ivoire': 'Ivory',
  'multicolore': 'Multicolor',
};

const EXACT_AR_TO_EN: Record<string, string> = Object.fromEntries(
  Object.entries(EXACT_FR_TO_AR)
    .filter(([fr]) => Boolean(EXACT_FR_TO_EN[fr]))
    .map(([fr, ar]) => [ar.trim(), EXACT_FR_TO_EN[fr]])
);

const EXACT_FR_TO_ES: Record<string, string> = {
  // Seeded product names
  'lanterne fassi en cuivre cisélé': 'Farol fassi de cobre cincelado',
  'coffre berbère en bois de cèdre sculpté': 'Arcón bereber de madera de cedro tallada',
  'plat ancien en céramique de fès': 'Plato antiguo de cerámica de Fez',
  'service à thé royal en argent ciselé': 'Juego de té real de plata cincelada',
  // Seeded product descriptions
  "lanterne octogonale ancienne en laiton et cuivre ajouré à motifs géométriques traditionnels de fès, patine authentique d'époque.":
    'Farol octogonal antiguo de latón y cobre calado con motivos geométricos tradicionales de Fez y pátina auténtica de época.',
  'coffre de mariage ancien du moyen-atlas en bois de cèdre massif sculpté à la main, ferrures et moraillon en laiton oxydé.':
    'Arcón de boda antiguo del Atlas Medio en madera maciza de cedro tallada a mano, con herrajes y cerradura de latón oxidado.',
  'grand plat décoratif ancien de fès émaillé vert émeraude et bleu de cobalt, motif floral étoilé peint à la main.':
    'Gran plato decorativo antiguo de Fez esmaltado en verde esmeralda y azul cobalto, con motivo floral estrellado pintado a mano.',
  "théière ancienne gravée à la main sur plateau circulaire ciselé en maillechort argenté, accompagnée de son sucrier d'époque.":
    'Tetera antigua grabada a mano sobre bandeja circular cincelada en alpaca plateada, acompañada de su azucarero de época.',
  // Seeded suppliers & warehouses
  'atelier dinanderie fès': 'Taller de calderería Fez',
  'artisanat moyen-atlas': 'Artesanía Atlas Medio',
  'poterie traditionnelle fès': 'Alfarería tradicional Fez',
  'orfèvrerie bab guissa': 'Orfebrería Bab Guissa',
  'magasin principal': 'Tienda Principal',
  'dépôt principal': 'Almacén Principal',
  'fès': 'Fez',
  'fes': 'Fez',
  'marrakech': 'Marrakech',
  'rabat': 'Rabat',
  'casablanca': 'Casablanca',
  'tanger': 'Tánger',
  'meknès': 'Mequinez',
  'essaouira': 'Esauira',
  'agadir': 'Agadir',
  // Categories
  'luminaire': 'Iluminación',
  'luminaires': 'Iluminación',
  'mobilier': 'Mobiliario',
  'meuble': 'Mobiliario',
  'meubles': 'Mobiliario',
  'céramique': 'Cerámica',
  'poterie': 'Alfarería',
  'argenterie': 'Platería',
  'service à thé': 'Juegos de té',
  'tapis': 'Alfombras',
  'bijoux': 'Joyería',
  'cuivre': 'Cobre',
  'dinanderie': 'Calderería tradicional',
  'bois': 'Madera',
  'décoration': 'Decoración',
  'textile': 'Textiles',
  'verrerie': 'Cristalería',
  'artisanat': 'Artesanía',
  'antiquité': 'Antigüedades',
  'antiquités': 'Antigüedades',
  'divers': 'Varios',
  // Colors
  'blanc': 'Blanco',
  'blanche': 'Blanca',
  'noir': 'Negro',
  'noire': 'Negra',
  'bleu': 'Azul',
  'bleue': 'Azul',
  'bleu de fès': 'Azul de Fez',
  'bleu cobalt': 'Azul cobalto',
  'vert': 'Verde',
  'verte': 'Verde',
  'vert émeraude': 'Verde esmeralda',
  'vert émeraude & bleu': 'Verde esmeralda y azul',
  'rouge': 'Rojo',
  'doré': 'Dorado',
  'dorée': 'Dorada',
  'or': 'Dorado',
  'argenté': 'Plateado',
  'argentée': 'Plateada',
  'argent': 'Plateado',
  'cuivré': 'Cobrizo',
  'bronze': 'Bronce',
  'laiton': 'Latón',
  'marron': 'Marrón',
  'bois naturel': 'Madera natural',
  'beige': 'Beige',
  'jaune': 'Amarillo',
  'orange': 'Naranja',
  'gris': 'Gris',
  'turquoise': 'Turquesa',
  'bordeaux': 'Burdeos',
  'ivoire': 'Marfil',
  'multicolore': 'Multicolor',
};

const EXACT_AR_TO_ES: Record<string, string> = Object.fromEntries(
  Object.entries(EXACT_FR_TO_AR)
    .filter(([fr]) => Boolean(EXACT_FR_TO_ES[fr]))
    .map(([fr, ar]) => [ar.trim(), EXACT_FR_TO_ES[fr]])
);

function capitalizeFr(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const RAW_PHRASES_FR_AR: Array<[string, string]> = [
  ['service à thé royal', 'طقم شاي ملكي'],
  ['service à thé', 'طقم شاي'],
  ['en bois de cèdre sculpté', 'من خشب الأرز المنحوت'],
  ['bois de cèdre massif', 'خشب الأرز الصلب'],
  ['bois de cèdre', 'خشب الأرز'],
  ['en cuivre cisélé', 'من النحاس المنقوش'],
  ['en argent ciselé', 'من الفضة المنقوشة'],
  ['en céramique de fès', 'من خزف فاس'],
  ['peint à la main', 'مرسوم يدوياً'],
  ['peinte à la main', 'مرسومة يدوياً'],
  ['sculpté à la main', 'منحوت يدوياً'],
  ['sculptée à la main', 'منحوتة يدوياً'],
  ['gravé à la main', 'منقوش يدوياً'],
  ['gravée à la main', 'منقوشة يدوياً'],
  ['fait main', 'صناعة يدوية'],
  ['faite main', 'صناعة يدوية'],
  ['du moyen-atlas', 'من الأطلس المتوسط'],
  ['moyen-atlas', 'الأطلس المتوسط'],
  ['motifs géométriques', 'زخارف هندسية'],
  ['motif floral', 'زخارف نباتية'],
  ['vert émeraude', 'أخضر زمردي'],
  ['bleu de cobalt', 'أزرق كوبالت'],
  ['bleu cobalt', 'أزرق كوبالت'],
  ['patine authentique', 'بريق عتيق أصيل'],
  ['coffre de mariage', 'صندوق زواج تقليدي'],
  ['plateau circulaire', 'صينية دائرية'],
  ['magasin principal', 'المتجر الرئيسي'],
  ['dépôt principal', 'المستودع الرئيسي'],
  ['lanterne fassi', 'فانوس فاسي'],
  ['lanterne', 'فانوس'],
  ['lustre', 'ثريا'],
  ['suspension', 'مصباح معلق'],
  ['applique', 'مصباح جداري'],
  ['bougeoir', 'شمعدان'],
  ['chandelier', 'شمعدان'],
  ['coffre berbère', 'صندوق أمازيغي'],
  ['coffre', 'صندوق'],
  ['commode', 'خزانة أدراج'],
  ['armoire', 'خزانة'],
  ['table basse', 'طاولة منخفضة'],
  ['table', 'طاولة'],
  ['chaise', 'كرسي'],
  ['miroir', 'مرآة'],
  ['cadre', 'إطار'],
  ['plat décoratif', 'طبق للزينة'],
  ['plat ancien', 'طبق أثري'],
  ['plat', 'طبق'],
  ['assiette', 'صحن'],
  ['bol', 'زبدية'],
  ['vase', 'مزهرية'],
  ['jarre', 'جرة'],
  ['pot', 'إناء'],
  ['théière', 'براد شاي'],
  ['sucrier', 'سكرية'],
  ['plateau', 'صينية'],
  ['aiguière', 'إبريق'],
  ['encensoir', 'مبخرة'],
  ['tapis berbère', 'زربية أمازيغية'],
  ['tapis', 'زربية'],
  ['kilim', 'كليم'],
  ['coussin', 'وسادة'],
  ['tenture', 'ستارة تقليدية'],
  ['collier', 'عقد'],
  ['bracelet', 'سوار'],
  ['bague', 'خاتم'],
  ['fibule', 'بروش أمازيغي'],
  ['poignard', 'خنجر'],
  ['sabre', 'سيف'],
  ['horloge', 'ساعة حائطية'],
  ['lampe', 'مصباح'],
  ['statuette', 'تمثال صغير'],
  ['sculpture', 'منحوتة'],
  ['tableau', 'لوحة'],
  ['en cuivre', 'من النحاس'],
  ['en laiton', 'من النحاس الأصفر'],
  ['en argent', 'من الفضة'],
  ['en bronze', 'من البرونز'],
  ['en bois', 'من الخشب'],
  ['en céramique', 'من الخزف'],
  ['en verre', 'من الزجاج'],
  ['en laine', 'من الصوف'],
  ['en cuir', 'من الجلد'],
  ['en fer forgé', 'من الحديد المطاوع'],
  ['cuivre', 'نحاس'],
  ['laiton', 'نحاس أصفر'],
  ['argent', 'فضة'],
  ['bronze', 'برونز'],
  ['bois', 'خشب'],
  ['cèdre', 'أرز'],
  ['céramique', 'خزف'],
  ['poterie', 'فخار'],
  ['marbre', 'رخام'],
  ['pierre', 'حجر'],
  ['laine', 'صوف'],
  ['soie', 'حرير'],
  ['cuir', 'جلد'],
  ['ciselé', 'منقوش'],
  ['ciselée', 'منقوشة'],
  ['sculpté', 'منحوت'],
  ['sculptée', 'منحوتة'],
  ['gravé', 'محفور'],
  ['gravée', 'محفورة'],
  ['ajouré', 'مخرم'],
  ['ajourée', 'مخرمة'],
  ['émaillé', 'مطلي بالمينا'],
  ['émaillée', 'مطلية بالمينا'],
  ['ancien', 'أثري'],
  ['ancienne', 'أثرية'],
  ['antique', 'عتيق'],
  ['traditionnel', 'تقليدي'],
  ['traditionnelle', 'تقليدية'],
  ['authentique', 'أصيل'],
  ['berbère', 'أمازيغي'],
  ['marocain', 'مغربي'],
  ['marocaine', 'مغربية'],
  ['fassi', 'فاسي'],
  ['royal', 'ملكي'],
  ['royale', 'ملكية'],
  ['grand', 'كبير'],
  ['grande', 'كبيرة'],
  ['petit', 'صغير'],
  ['petite', 'صغيرة'],
  ['octogonal', 'مثمن'],
  ['octogonale', 'مثمنة'],
  ['circulaire', 'دائري'],
  ['rectangulaire', 'مستطيل'],
  ['décoratif', 'تزييني'],
  ['décorative', 'تزيينية'],
  ['de fès', 'من فاس'],
  ['de marrakech', 'من مراكش'],
  ['de rabat', 'من الرباط'],
  ['fès', 'فاس'],
  ['marrakech', 'مراكش'],
  ['rabat', 'الرباط'],
  ['blanc', 'أبيض'],
  ['blanche', 'بيضاء'],
  ['noir', 'أسود'],
  ['noire', 'سوداء'],
  ['bleu', 'أزرق'],
  ['bleue', 'زرقاء'],
  ['vert', 'أخضر'],
  ['verte', 'خضراء'],
  ['rouge', 'أحمر'],
  ['doré', 'ذهبي'],
  ['dorée', 'ذهبية'],
  ['argenté', 'فضي'],
  ['argentée', 'فضية'],
  ['marron', 'بني'],
  ['beige', 'بيج'],
  ['jaune', 'أصفر'],
  ['gris', 'رمادي'],
  ['turquoise', 'فيروزي'],
  ['avec', 'مع'],
  ['et', 'و'],
  ['pour', 'لـ'],
];

const RAW_PHRASES_FR_EN: Array<[string, string]> = [
  ['service à thé royal', 'royal tea service'],
  ['service à thé', 'tea service'],
  ['en bois de cèdre sculpté', 'in carved cedarwood'],
  ['bois de cèdre massif', 'solid cedarwood'],
  ['bois de cèdre', 'cedarwood'],
  ['en cuivre cisélé', 'in chiseled copper'],
  ['en argent ciselé', 'in chiseled silver'],
  ['en céramique de fès', 'in Fez ceramic'],
  ['peint à la main', 'hand-painted'],
  ['peinte à la main', 'hand-painted'],
  ['sculpté à la main', 'hand-carved'],
  ['sculptée à la main', 'hand-carved'],
  ['gravé à la main', 'hand-engraved'],
  ['gravée à la main', 'hand-engraved'],
  ['fait main', 'handmade'],
  ['faite main', 'handmade'],
  ['du moyen-atlas', 'from the Middle Atlas'],
  ['moyen-atlas', 'Middle Atlas'],
  ['motifs géométriques', 'geometric motifs'],
  ['motif floral', 'floral motif'],
  ['vert émeraude', 'emerald green'],
  ['bleu de cobalt', 'cobalt blue'],
  ['bleu cobalt', 'cobalt blue'],
  ['patine authentique', 'authentic patina'],
  ['coffre de mariage', 'wedding chest'],
  ['plateau circulaire', 'circular tray'],
  ['magasin principal', 'Main Store'],
  ['dépôt principal', 'Main Warehouse'],
  ['lanterne fassi', 'Fassi lantern'],
  ['lanterne', 'lantern'],
  ['lustre', 'chandelier'],
  ['suspension', 'pendant lamp'],
  ['applique', 'wall sconce'],
  ['bougeoir', 'candlestick'],
  ['chandelier', 'candelabra'],
  ['coffre berbère', 'Berber chest'],
  ['coffre', 'chest'],
  ['commode', 'chest of drawers'],
  ['armoire', 'wardrobe'],
  ['table basse', 'coffee table'],
  ['table', 'table'],
  ['chaise', 'chair'],
  ['miroir', 'mirror'],
  ['cadre', 'frame'],
  ['plat décoratif', 'decorative plate'],
  ['plat ancien', 'antique plate'],
  ['plat', 'plate'],
  ['assiette', 'dish'],
  ['bol', 'bowl'],
  ['vase', 'vase'],
  ['jarre', 'jar'],
  ['pot', 'pot'],
  ['théière', 'teapot'],
  ['sucrier', 'sugar bowl'],
  ['plateau', 'tray'],
  ['aiguière', 'ewer'],
  ['encensoir', 'incense burner'],
  ['tapis berbère', 'Berber rug'],
  ['tapis', 'rug'],
  ['kilim', 'kilim'],
  ['coussin', 'cushion'],
  ['tenture', 'wall hanging'],
  ['collier', 'necklace'],
  ['bracelet', 'bracelet'],
  ['bague', 'ring'],
  ['fibule', 'Berber fibula'],
  ['poignard', 'dagger'],
  ['sabre', 'saber'],
  ['horloge', 'wall clock'],
  ['lampe', 'lamp'],
  ['statuette', 'statuette'],
  ['sculpture', 'sculpture'],
  ['tableau', 'painting'],
  ['en cuivre', 'in copper'],
  ['en laiton', 'in brass'],
  ['en argent', 'in silver'],
  ['en bronze', 'in bronze'],
  ['en bois', 'in wood'],
  ['en céramique', 'in ceramic'],
  ['en verre', 'in glass'],
  ['en laine', 'in wool'],
  ['en cuir', 'in leather'],
  ['en fer forgé', 'in wrought iron'],
  ['cuivre', 'copper'],
  ['laiton', 'brass'],
  ['argent', 'silver'],
  ['bronze', 'bronze'],
  ['bois', 'wood'],
  ['cèdre', 'cedar'],
  ['céramique', 'ceramic'],
  ['poterie', 'pottery'],
  ['marbre', 'marble'],
  ['pierre', 'stone'],
  ['laine', 'wool'],
  ['soie', 'silk'],
  ['cuir', 'leather'],
  ['ciselé', 'chiseled'],
  ['ciselée', 'chiseled'],
  ['sculpté', 'carved'],
  ['sculptée', 'carved'],
  ['gravé', 'engraved'],
  ['gravée', 'engraved'],
  ['ajouré', 'pierced'],
  ['ajourée', 'pierced'],
  ['émaillé', 'glazed'],
  ['émaillée', 'glazed'],
  ['ancien', 'antique'],
  ['ancienne', 'antique'],
  ['antique', 'antique'],
  ['traditionnel', 'traditional'],
  ['traditionnelle', 'traditional'],
  ['authentique', 'authentic'],
  ['berbère', 'Berber'],
  ['marocain', 'Moroccan'],
  ['marocaine', 'Moroccan'],
  ['fassi', 'Fassi'],
  ['royal', 'royal'],
  ['royale', 'royal'],
  ['grand', 'large'],
  ['grande', 'large'],
  ['petit', 'small'],
  ['petite', 'small'],
  ['octogonal', 'octagonal'],
  ['octogonale', 'octagonal'],
  ['circulaire', 'circular'],
  ['rectangulaire', 'rectangular'],
  ['décoratif', 'decorative'],
  ['décorative', 'decorative'],
  ['de fès', 'from Fez'],
  ['de marrakech', 'from Marrakech'],
  ['de rabat', 'from Rabat'],
  ['fès', 'Fez'],
  ['marrakech', 'Marrakech'],
  ['rabat', 'Rabat'],
  ['blanc', 'white'],
  ['blanche', 'white'],
  ['noir', 'black'],
  ['noire', 'black'],
  ['bleu', 'blue'],
  ['bleue', 'blue'],
  ['vert', 'green'],
  ['verte', 'green'],
  ['rouge', 'red'],
  ['doré', 'gold'],
  ['dorée', 'gold'],
  ['argenté', 'silver'],
  ['argentée', 'silver'],
  ['marron', 'brown'],
  ['beige', 'beige'],
  ['jaune', 'yellow'],
  ['gris', 'gray'],
  ['turquoise', 'turquoise'],
  ['avec', 'with'],
  ['et', 'and'],
  ['pour', 'for'],
];

const RAW_PHRASES_FR_ES: Array<[string, string]> = [
  ['service à thé royal', 'juego de té real'],
  ['service à thé', 'juego de té'],
  ['en bois de cèdre sculpté', 'de madera de cedro tallada'],
  ['bois de cèdre massif', 'madera maciza de cedro'],
  ['bois de cèdre', 'madera de cedro'],
  ['en cuivre cisélé', 'de cobre cincelado'],
  ['en argent ciselé', 'de plata cincelada'],
  ['en céramique de fès', 'de cerámica de Fez'],
  ['peint à la main', 'pintado a mano'],
  ['peinte à la main', 'pintada a mano'],
  ['sculpté à la main', 'tallado a mano'],
  ['sculptée à la main', 'tallada a mano'],
  ['gravé à la main', 'grabado a mano'],
  ['gravée à la main', 'grabada a mano'],
  ['fait main', 'hecho a mano'],
  ['faite main', 'hecha a mano'],
  ['du moyen-atlas', 'del Atlas Medio'],
  ['moyen-atlas', 'Atlas Medio'],
  ['motifs géométriques', 'motivos geométricos'],
  ['motif floral', 'motivo floral'],
  ['vert émeraude', 'verde esmeralda'],
  ['bleu de cobalt', 'azul cobalto'],
  ['bleu cobalt', 'azul cobalto'],
  ['patine authentique', 'pátina auténtica'],
  ['coffre de mariage', 'arcón de boda'],
  ['plateau circulaire', 'bandeja circular'],
  ['magasin principal', 'Tienda Principal'],
  ['dépôt principal', 'Almacén Principal'],
  ['lanterne fassi', 'farol fassi'],
  ['lanterne', 'farol'],
  ['lustre', 'lámpara de araña'],
  ['suspension', 'lámpara colgante'],
  ['applique', 'aplique de pared'],
  ['bougeoir', 'candelero'],
  ['chandelier', 'candelabro'],
  ['coffre berbère', 'arcón bereber'],
  ['coffre', 'arcón'],
  ['commode', 'cómoda'],
  ['armoire', 'armario'],
  ['table basse', 'mesa baja'],
  ['table', 'mesa'],
  ['chaise', 'silla'],
  ['miroir', 'espejo'],
  ['cadre', 'marco'],
  ['plat décoratif', 'plato decorativo'],
  ['plat ancien', 'plato antiguo'],
  ['plat', 'plato'],
  ['assiette', 'plato hondo'],
  ['bol', 'cuenco'],
  ['vase', 'jarrón'],
  ['jarre', 'tinaja'],
  ['pot', 'vasija'],
  ['théière', 'tetera'],
  ['sucrier', 'azucarero'],
  ['plateau', 'bandeja'],
  ['aiguière', 'aguamanil'],
  ['encensoir', 'incensario'],
  ['tapis berbère', 'alfombra bereber'],
  ['tapis', 'alfombra'],
  ['kilim', 'kilim'],
  ['coussin', 'cojín'],
  ['tenture', 'tapiz mural'],
  ['collier', 'collar'],
  ['bracelet', 'pulsera'],
  ['bague', 'anillo'],
  ['fibule', 'fíbula bereber'],
  ['poignard', 'puñal'],
  ['sabre', 'sable'],
  ['horloge', 'reloj de pared'],
  ['lampe', 'lámpara'],
  ['statuette', 'estatuilla'],
  ['sculpture', 'escultura'],
  ['tableau', 'cuadro'],
  ['en cuivre', 'de cobre'],
  ['en laiton', 'de latón'],
  ['en argent', 'de plata'],
  ['en bronze', 'de bronce'],
  ['en bois', 'de madera'],
  ['en céramique', 'de cerámica'],
  ['en verre', 'de vidrio'],
  ['en laine', 'de lana'],
  ['en cuir', 'de cuero'],
  ['en fer forgé', 'de hierro forjado'],
  ['cuivre', 'cobre'],
  ['laiton', 'latón'],
  ['argent', 'plata'],
  ['bronze', 'bronce'],
  ['bois', 'madera'],
  ['cèdre', 'cedro'],
  ['céramique', 'cerámica'],
  ['poterie', 'alfarería'],
  ['marbre', 'mármol'],
  ['pierre', 'piedra'],
  ['laine', 'lana'],
  ['soie', 'seda'],
  ['cuir', 'cuero'],
  ['ciselé', 'cincelado'],
  ['ciselée', 'cincelada'],
  ['sculpté', 'tallado'],
  ['sculptée', 'tallada'],
  ['gravé', 'grabado'],
  ['gravée', 'grabada'],
  ['ajouré', 'calado'],
  ['ajourée', 'calada'],
  ['émaillé', 'esmaltado'],
  ['émaillée', 'esmaltada'],
  ['ancien', 'antiguo'],
  ['ancienne', 'antigua'],
  ['antique', 'antiguo'],
  ['traditionnel', 'tradicional'],
  ['traditionnelle', 'tradicional'],
  ['authentique', 'auténtico'],
  ['berbère', 'bereber'],
  ['marocain', 'marroquí'],
  ['marocaine', 'marroquí'],
  ['fassi', 'fassi'],
  ['royal', 'real'],
  ['royale', 'real'],
  ['grand', 'grande'],
  ['grande', 'gran'],
  ['petit', 'pequeño'],
  ['petite', 'pequeña'],
  ['octogonal', 'octogonal'],
  ['octogonale', 'octogonal'],
  ['circulaire', 'circular'],
  ['rectangulaire', 'rectangular'],
  ['décoratif', 'decorativo'],
  ['décorative', 'decorativa'],
  ['de fès', 'de Fez'],
  ['de marrakech', 'de Marrakech'],
  ['de rabat', 'de Rabat'],
  ['fès', 'Fez'],
  ['marrakech', 'Marrakech'],
  ['rabat', 'Rabat'],
  ['blanc', 'blanco'],
  ['blanche', 'blanca'],
  ['noir', 'negro'],
  ['noire', 'negra'],
  ['bleu', 'azul'],
  ['bleue', 'azul'],
  ['vert', 'verde'],
  ['verte', 'verde'],
  ['rouge', 'rojo'],
  ['doré', 'dorado'],
  ['dorée', 'dorada'],
  ['argenté', 'plateado'],
  ['argentée', 'plateada'],
  ['marron', 'marrón'],
  ['beige', 'beige'],
  ['jaune', 'amarillo'],
  ['gris', 'gris'],
  ['turquoise', 'turquesa'],
  ['avec', 'con'],
  ['et', 'y'],
  ['pour', 'para'],
];

const PHRASE_GLOSSARY_FR_AR: Array<[string, string]> = [...RAW_PHRASES_FR_AR].sort(
  (a, b) => b[0].length - a[0].length
);

const PHRASE_GLOSSARY_AR_FR: Array<[string, string]> = [...PHRASE_GLOSSARY_FR_AR]
  .map(([fr, ar]): [string, string] => [ar, fr])
  .sort((a, b) => b[0].length - a[0].length);

const PHRASE_GLOSSARY_FR_EN: Array<[string, string]> = [...RAW_PHRASES_FR_EN].sort(
  (a, b) => b[0].length - a[0].length
);

const EN_BY_FR_MAP = new Map(RAW_PHRASES_FR_EN);
const PHRASE_GLOSSARY_AR_EN: Array<[string, string]> = RAW_PHRASES_FR_AR.reduce<Array<[string, string]>>(
  (acc, [fr, ar]) => {
    const en = EN_BY_FR_MAP.get(fr);
    if (en) acc.push([ar, en]);
    return acc;
  },
  []
).sort((a, b) => b[0].length - a[0].length);

const PHRASE_GLOSSARY_FR_ES: Array<[string, string]> = [...RAW_PHRASES_FR_ES].sort(
  (a, b) => b[0].length - a[0].length
);

const ES_BY_FR_MAP = new Map(RAW_PHRASES_FR_ES);
const PHRASE_GLOSSARY_AR_ES: Array<[string, string]> = RAW_PHRASES_FR_AR.reduce<Array<[string, string]>>(
  (acc, [fr, ar]) => {
    const es = ES_BY_FR_MAP.get(fr);
    if (es) acc.push([ar, es]);
    return acc;
  },
  []
).sort((a, b) => b[0].length - a[0].length);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function translateTextAuto(rawText: string, targetLang: Language): string {
  const text = String(rawText || '').trim();
  if (!text) return '';

  const isInputAr = containsArabicScript(text);
  if (targetLang === 'ar' && isInputAr) return text;
  if (targetLang === 'fr' && !isInputAr) return text;

  const lower = text.toLowerCase();
  if (targetLang === 'ar') {
    if (EXACT_FR_TO_AR[lower]) return EXACT_FR_TO_AR[lower];
    let result = text;
    for (const [fr, ar] of PHRASE_GLOSSARY_FR_AR) {
      const re = new RegExp(`(?<![A-Za-zÀ-ÿ0-9])${escapeRegExp(fr)}(?![A-Za-zÀ-ÿ0-9])`, 'gi');
      result = result.replace(re, ar);
    }
    // Clean up stray French connector prepositions left adjacent to Arabic words
    result = result
      .replace(/(?:^|\s)(?:en|de|du|des|la|le|les|à|au|aux|d'|l')\s+(?=[\u0600-\u06FF])/gi, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return result;
  }

  if (targetLang === 'en') {
    if (isInputAr) {
      if (EXACT_AR_TO_EN[text]) return EXACT_AR_TO_EN[text];
      let result = text;
      for (const [ar, en] of PHRASE_GLOSSARY_AR_EN) {
        if (result.includes(ar)) {
          result = result.split(ar).join(en);
        }
      }
      result = result.replace(/\s{2,}/g, ' ').trim();
      return capitalizeFr(result);
    }
    if (EXACT_FR_TO_EN[lower]) return EXACT_FR_TO_EN[lower];
    let result = text;
    for (const [fr, en] of PHRASE_GLOSSARY_FR_EN) {
      const re = new RegExp(`(?<![A-Za-zÀ-ÿ0-9])${escapeRegExp(fr)}(?![A-Za-zÀ-ÿ0-9])`, 'gi');
      result = result.replace(re, en);
    }
    result = result.replace(/\s{2,}/g, ' ').trim();
    return capitalizeFr(result);
  }

  if (targetLang === 'es') {
    if (isInputAr) {
      if (EXACT_AR_TO_ES[text]) return EXACT_AR_TO_ES[text];
      let result = text;
      for (const [ar, es] of PHRASE_GLOSSARY_AR_ES) {
        if (result.includes(ar)) {
          result = result.split(ar).join(es);
        }
      }
      result = result.replace(/\s{2,}/g, ' ').trim();
      return capitalizeFr(result);
    }
    if (EXACT_FR_TO_ES[lower]) return EXACT_FR_TO_ES[lower];
    let result = text;
    for (const [fr, es] of PHRASE_GLOSSARY_FR_ES) {
      const re = new RegExp(`(?<![A-Za-zÀ-ÿ0-9])${escapeRegExp(fr)}(?![A-Za-zÀ-ÿ0-9])`, 'gi');
      result = result.replace(re, es);
    }
    result = result.replace(/\s{2,}/g, ' ').trim();
    return capitalizeFr(result);
  }

  // targetLang === 'fr'
  if (EXACT_AR_TO_FR[text]) return EXACT_AR_TO_FR[text];
  let result = text;
  for (const [ar, fr] of PHRASE_GLOSSARY_AR_FR) {
    if (result.includes(ar)) {
      result = result.split(ar).join(fr);
    }
  }
  result = result.replace(/\s{2,}/g, ' ').trim();
  return capitalizeFr(result);
}

export function populateBilingualProductFields<T extends BilingualTextPayload>(
  payload: T,
  sourceLang: Language = 'fr'
): T & Required<BilingualTextPayload> {
  const rawName = (payload.name || '').trim();
  const rawDesc = (payload.description || '').trim();
  const rawCat = (payload.category || '').trim();
  const rawColor = (payload.color || '').trim();

  const nameIsAr = rawName ? containsArabicScript(rawName) : sourceLang === 'ar';
  const descIsAr = rawDesc ? containsArabicScript(rawDesc) : sourceLang === 'ar';
  const catIsAr = rawCat ? containsArabicScript(rawCat) : sourceLang === 'ar';
  const colorIsAr = rawColor ? containsArabicScript(rawColor) : sourceLang === 'ar';

  const nameFr = (payload.nameFr || '').trim() || (!nameIsAr ? rawName : translateTextAuto(rawName, 'fr'));
  const nameAr = (payload.nameAr || '').trim() || (nameIsAr ? rawName : translateTextAuto(rawName, 'ar'));

  const descriptionFr =
    (payload.descriptionFr || '').trim() ||
    (!descIsAr ? rawDesc : translateTextAuto(rawDesc, 'fr'));
  const descriptionAr =
    (payload.descriptionAr || '').trim() ||
    (descIsAr ? rawDesc : translateTextAuto(rawDesc, 'ar'));

  const categoryFr =
    (payload.categoryFr || '').trim() || (!catIsAr ? rawCat : translateTextAuto(rawCat, 'fr'));
  const categoryAr =
    (payload.categoryAr || '').trim() || (catIsAr ? rawCat : translateTextAuto(rawCat, 'ar'));

  const colorFr =
    (payload.colorFr || '').trim() || (!colorIsAr ? rawColor : translateTextAuto(rawColor, 'fr'));
  const colorAr =
    (payload.colorAr || '').trim() || (colorIsAr ? rawColor : translateTextAuto(rawColor, 'ar'));

  return {
    ...payload,
    name: rawName || nameFr || nameAr,
    nameFr,
    nameAr,
    description: rawDesc || descriptionFr || descriptionAr,
    descriptionFr,
    descriptionAr,
    category: rawCat || categoryFr || categoryAr,
    categoryFr,
    categoryAr,
    color: rawColor || colorFr || colorAr,
    colorFr,
    colorAr,
  };
}

export function getLocalizedProductText(
  product: Pick<
    Product,
    | 'name'
    | 'nameFr'
    | 'nameAr'
    | 'description'
    | 'descriptionFr'
    | 'descriptionAr'
    | 'category'
    | 'categoryFr'
    | 'categoryAr'
    | 'color'
    | 'colorFr'
    | 'colorAr'
    | 'warehouseName'
    | 'supplier'
  >,
  lang: Language
): {
  name: string;
  description: string;
  category: string;
  color: string;
  warehouseName: string;
  supplier: string;
} {
  if (lang === 'ar') {
    const name =
      (product.nameAr || '').trim() || translateTextAuto(product.nameFr || product.name, 'ar');
    const description =
      (product.descriptionAr || '').trim() ||
      translateTextAuto(product.descriptionFr || product.description, 'ar');
    const category =
      (product.categoryAr || '').trim() ||
      translateTextAuto(product.categoryFr || product.category || '', 'ar');
    const color =
      (product.colorAr || '').trim() ||
      translateTextAuto(product.colorFr || product.color || '', 'ar');
    const warehouseName = translateTextAuto(product.warehouseName || '', 'ar');
    const supplier = translateTextAuto(product.supplier || '', 'ar');
    return { name, description, category, color, warehouseName, supplier };
  }

  if (lang === 'en' || lang === 'es') {
    const name = translateTextAuto(
      (product.nameFr || '').trim() || product.name || product.nameAr || '',
      lang
    );
    const description = translateTextAuto(
      (product.descriptionFr || '').trim() || product.description || product.descriptionAr || '',
      lang
    );
    const category = translateTextAuto(
      (product.categoryFr || '').trim() || product.category || product.categoryAr || '',
      lang
    );
    const color = translateTextAuto(
      (product.colorFr || '').trim() || product.color || product.colorAr || '',
      lang
    );
    const warehouseName = translateTextAuto(product.warehouseName || '', lang);
    const supplier = translateTextAuto(product.supplier || '', lang);
    return { name, description, category, color, warehouseName, supplier };
  }

  const name =
    (product.nameFr || '').trim() || translateTextAuto(product.nameAr || product.name, 'fr');
  const description =
    (product.descriptionFr || '').trim() ||
    translateTextAuto(product.descriptionAr || product.description, 'fr');
  const category =
    (product.categoryFr || '').trim() ||
    translateTextAuto(product.categoryAr || product.category || '', 'fr');
  const color =
    (product.colorFr || '').trim() ||
    translateTextAuto(product.colorAr || product.color || '', 'fr');
  const warehouseName = translateTextAuto(product.warehouseName || '', 'fr');
  const supplier = translateTextAuto(product.supplier || '', 'fr');
  return { name, description, category, color, warehouseName, supplier };
}

export function localizeProduct(product: Product, lang: Language): Product {
  const loc = getLocalizedProductText(product, lang);
  return {
    ...product,
    name: loc.name,
    description: loc.description,
    category: loc.category,
    color: loc.color,
    warehouseName: loc.warehouseName,
    supplier: loc.supplier,
  };
}

export function localizeWarehouse(warehouse: Warehouse, lang: Language): Warehouse {
  return {
    ...warehouse,
    name: translateTextAuto(warehouse.name, lang),
    location: translateTextAuto(warehouse.location || '', lang),
  };
}

export function localizeProductHistoryEvent(
  event: ProductHistoryEvent,
  lang: Language
): ProductHistoryEvent {
  if (lang === 'fr') return event;

  let summary = event.summary || '';
  let details = event.details || '';

  if (lang === 'en') {
    summary = summary
      .replace(/^Fiche créée\s*/i, 'Record created ')
      .replace(/^Fiche initialisée\s*/i, 'Record initialized ')
      .replace(/^Article créé\s*/i, 'Item created ')
      .replace(/^Mise à jour fiche/i, 'Record updated')
      .replace(/^Vente QR\s*/i, 'QR Sale ')
      .replace(/^Vente POS\s*/i, 'POS Sale ')
      .replace(/^Annulation facture\s*/i, 'Invoice cancelled ')
      .replace(/^Transfert vers\s*/i, 'Transfer to ');

    details = details
      .replace(/Fournisseur:\s*/gi, 'Supplier: ')
      .replace(/Client:\s*/gi, 'Customer: ')
      .replace(/Client comptoir/gi, 'Walk-in customer')
      .replace(/Magasin Principal/gi, 'Main Store');

    details = details
      .split(' · ')
      .map((part) => translateTextAuto(part, 'en'))
      .join(' · ');

    return {
      ...event,
      summary,
      details,
    };
  }

  if (lang === 'es') {
    summary = summary
      .replace(/^Fiche créée\s*/i, 'Ficha creada ')
      .replace(/^Fiche initialisée\s*/i, 'Ficha inicializada ')
      .replace(/^Article créé\s*/i, 'Artículo creado ')
      .replace(/^Mise à jour fiche/i, 'Ficha actualizada')
      .replace(/^Vente QR\s*/i, 'Venta QR ')
      .replace(/^Vente POS\s*/i, 'Venta TPV ')
      .replace(/^Annulation facture\s*/i, 'Factura anulada ')
      .replace(/^Transfert vers\s*/i, 'Transferencia a ');

    details = details
      .replace(/Fournisseur:\s*/gi, 'Proveedor: ')
      .replace(/Client:\s*/gi, 'Cliente: ')
      .replace(/Client comptoir/gi, 'Cliente de mostrador')
      .replace(/Magasin Principal/gi, 'Tienda Principal');

    details = details
      .split(' · ')
      .map((part) => translateTextAuto(part, 'es'))
      .join(' · ');

    return {
      ...event,
      summary,
      details,
    };
  }

  summary = summary
    .replace(/^Fiche créée\s*/i, 'تم إنشاء البطاقة ')
    .replace(/^Fiche initialisée\s*/i, 'تمت تهيئة البطاقة ')
    .replace(/^Article créé\s*/i, 'تمت إضافة المنتج ')
    .replace(/^Mise à jour fiche/i, 'تم تحديث البطاقة')
    .replace(/^Vente QR\s*/i, 'بيع عبر QR ')
    .replace(/^Vente POS\s*/i, 'بيع مباشر ')
    .replace(/^Annulation facture\s*/i, 'إلغاء الفاتورة ')
    .replace(/^Transfert vers\s*/i, 'تحويل إلى ');

  details = details
    .replace(/Fournisseur:\s*/gi, 'المورد: ')
    .replace(/Client:\s*/gi, 'العميل: ')
    .replace(/Client comptoir/gi, 'عميل عابر')
    .replace(/Magasin Principal/gi, 'المتجر الرئيسي');

  details = details
    .split(' · ')
    .map((part) => (containsArabicScript(part) ? part : translateTextAuto(part, 'ar')))
    .join(' · ');

  return {
    ...event,
    summary,
    details,
  };
}
