import {
  getExampleNumber,
  isSupportedCountry,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js';
import examples from 'libphonenumber-js/mobile/examples';

export type KnownPaymentMethodId =
  | 'mtn_momo'
  | 'airtel_money'
  | 'mpesa'
  | 'orange_money'
  | 'wave'
  | 'moov_money'
  | 'tigo_pesa'
  | 'tnm_mpamba'
  | 'zamtel_kwacha'
  | 'telebirr'
  | 'cbe_birr'
  | 'ecocash'
  | 'halopesa'
  | 'evc_plus'
  | 'inwi_money'
  | 'fawry'
  | 'opay'
  | 'palmpay'
  | 'mvola'
  | 'd17'
  | 'flooz'
  | 'tmoney'
  | 'equitel'
  | 'instapay'
  | 'unitel_money'
  | 'visa'
  | 'mastercard'
  | 'bank_transfer';

export type PaymentMethodId = KnownPaymentMethodId | (string & {});

export type PaymentMethodCategory = 'mobile_money' | 'card' | 'bank_transfer' | 'wallet';

export interface PaymentMethodCatalogEntry {
  id: PaymentMethodId;
  name: string;
  category: PaymentMethodCategory;
  shortLabel: string;
  description: string;
  accentColor: string;
}

export interface AfricanCountryCatalogEntry {
  code: string;
  name: string;
  flag: string;
  defaultCurrency: string;
  dialCode: string;
  phoneExample: string;
  region:
    | 'East Africa'
    | 'West Africa'
    | 'Central Africa'
    | 'Southern Africa'
    | 'North Africa';
  /** Known mobile money / local digital wallet operators operating in this country (metadata only) */
  localOperators: PaymentMethodId[];
  /** True only for optional non-sovereign territories like Western Sahara (EH) */
  isOptionalTerritory?: boolean;
  /** Search aliases (local names, abbreviations) */
  aliases?: string[];
}

/**
 * Comprehensive Payment Method & Mobile Money Operator Catalogue.
 * Note: Presence here describes the real-world operator definition only.
 * Actual checkout availability is governed separately by verified gateway & admin provider config.
 */
export const PAYMENT_METHOD_CATALOG: Record<string, PaymentMethodCatalogEntry> = {
  mtn_momo: {
    id: 'mtn_momo',
    name: 'MTN Mobile Money',
    category: 'mobile_money',
    shortLabel: 'MTN MoMo',
    description: 'MTN Mobile Money wallet collection',
    accentColor: '#FFCC00',
  },
  airtel_money: {
    id: 'airtel_money',
    name: 'Airtel Money',
    category: 'mobile_money',
    shortLabel: 'Airtel',
    description: 'Airtel Money mobile wallet prompt',
    accentColor: '#E40000',
  },
  mpesa: {
    id: 'mpesa',
    name: 'M-Pesa',
    category: 'mobile_money',
    shortLabel: 'M-Pesa',
    description: 'Safaricom / Vodacom M-Pesa mobile wallet',
    accentColor: '#00A651',
  },
  orange_money: {
    id: 'orange_money',
    name: 'Orange Money',
    category: 'mobile_money',
    shortLabel: 'Orange',
    description: 'Orange Money mobile wallet',
    accentColor: '#FF7900',
  },
  wave: {
    id: 'wave',
    name: 'Wave Mobile Money',
    category: 'mobile_money',
    shortLabel: 'Wave',
    description: 'Wave mobile money transfer',
    accentColor: '#1DA1F2',
  },
  moov_money: {
    id: 'moov_money',
    name: 'Moov Money',
    category: 'mobile_money',
    shortLabel: 'Moov',
    description: 'Moov Africa mobile money',
    accentColor: '#0055A4',
  },
  tigo_pesa: {
    id: 'tigo_pesa',
    name: 'Tigo Pesa',
    category: 'mobile_money',
    shortLabel: 'Tigo Pesa',
    description: 'Tigo Pesa / Mixx mobile money',
    accentColor: '#00377B',
  },
  tnm_mpamba: {
    id: 'tnm_mpamba',
    name: 'TNM Mpamba',
    category: 'mobile_money',
    shortLabel: 'Mpamba',
    description: 'TNM Mpamba mobile money (Malawi)',
    accentColor: '#009E49',
  },
  zamtel_kwacha: {
    id: 'zamtel_kwacha',
    name: 'Zamtel Kwacha',
    category: 'mobile_money',
    shortLabel: 'Zamtel',
    description: 'Zamtel Mobile Money (Zambia)',
    accentColor: '#16A34A',
  },
  telebirr: {
    id: 'telebirr',
    name: 'telebirr',
    category: 'mobile_money',
    shortLabel: 'telebirr',
    description: 'Ethio Telecom telebirr wallet',
    accentColor: '#0093DD',
  },
  cbe_birr: {
    id: 'cbe_birr',
    name: 'CBE Birr',
    category: 'mobile_money',
    shortLabel: 'CBE Birr',
    description: 'Commercial Bank of Ethiopia mobile wallet',
    accentColor: '#7C3AED',
  },
  ecocash: {
    id: 'ecocash',
    name: 'EcoCash',
    category: 'mobile_money',
    shortLabel: 'EcoCash',
    description: 'EcoCash mobile money',
    accentColor: '#0066B3',
  },
  halopesa: {
    id: 'halopesa',
    name: 'HaloPesa',
    category: 'mobile_money',
    shortLabel: 'HaloPesa',
    description: 'Halotel mobile money (Tanzania)',
    accentColor: '#F97316',
  },
  evc_plus: {
    id: 'evc_plus',
    name: 'EVC Plus',
    category: 'mobile_money',
    shortLabel: 'EVC+',
    description: 'Hormuud EVC Plus mobile money',
    accentColor: '#10B981',
  },
  inwi_money: {
    id: 'inwi_money',
    name: 'inwi money / Cash Plus',
    category: 'mobile_money',
    shortLabel: 'inwi',
    description: 'Moroccan mobile wallet',
    accentColor: '#A855F7',
  },
  fawry: {
    id: 'fawry',
    name: 'Fawry',
    category: 'wallet',
    shortLabel: 'Fawry',
    description: 'Fawry e-payment network (Egypt)',
    accentColor: '#F59E0B',
  },
  instapay: {
    id: 'instapay',
    name: 'InstaPay Egypt',
    category: 'bank_transfer',
    shortLabel: 'InstaPay',
    description: 'Instant bank wallet network (Egypt)',
    accentColor: '#6366F1',
  },
  opay: {
    id: 'opay',
    name: 'OPay',
    category: 'wallet',
    shortLabel: 'OPay',
    description: 'OPay digital wallet (Nigeria)',
    accentColor: '#10B981',
  },
  palmpay: {
    id: 'palmpay',
    name: 'PalmPay',
    category: 'wallet',
    shortLabel: 'PalmPay',
    description: 'PalmPay digital wallet (Nigeria)',
    accentColor: '#6D28D9',
  },
  mvola: {
    id: 'mvola',
    name: 'MVola',
    category: 'mobile_money',
    shortLabel: 'MVola',
    description: 'Telma MVola mobile money (Madagascar)',
    accentColor: '#EAB308',
  },
  d17: {
    id: 'd17',
    name: 'D17',
    category: 'wallet',
    shortLabel: 'D17',
    description: 'La Poste Tunisienne D17 mobile wallet',
    accentColor: '#2563EB',
  },
  flooz: {
    id: 'flooz',
    name: 'Flooz (Moov)',
    category: 'mobile_money',
    shortLabel: 'Flooz',
    description: 'Moov Africa Flooz wallet (Togo)',
    accentColor: '#0284C7',
  },
  tmoney: {
    id: 'tmoney',
    name: 'TMoney (Yas)',
    category: 'mobile_money',
    shortLabel: 'TMoney',
    description: 'Togocom TMoney wallet',
    accentColor: '#0EA5E9',
  },
  equitel: {
    id: 'equitel',
    name: 'Equitel / Airtel Money',
    category: 'mobile_money',
    shortLabel: 'Equitel',
    description: 'Equity Bank Equitel mobile line',
    accentColor: '#991B1B',
  },
  unitel_money: {
    id: 'unitel_money',
    name: 'Unitel Money',
    category: 'mobile_money',
    shortLabel: 'Unitel',
    description: 'Unitel Money mobile wallet (Angola)',
    accentColor: '#F97316',
  },
  visa: {
    id: 'visa',
    name: 'Visa',
    category: 'card',
    shortLabel: 'Visa',
    description: 'Visa debit & credit card',
    accentColor: '#1434CB',
  },
  mastercard: {
    id: 'mastercard',
    name: 'Mastercard',
    category: 'card',
    shortLabel: 'Mastercard',
    description: 'Mastercard debit & credit card',
    accentColor: '#EB001B',
  },
  bank_transfer: {
    id: 'bank_transfer',
    name: 'Bank Transfer',
    category: 'bank_transfer',
    shortLabel: 'Bank',
    description: 'Direct local bank transfer / EFT',
    accentColor: '#3B82F6',
  },
};

/**
 * All 54 internationally recognized sovereign states in Africa,
 * plus Western Sahara (EH) marked isOptionalTerritory: true (admin-toggleable).
 * Sorted alphabetically by full English name.
 */
export const AFRICAN_COUNTRIES_CATALOG: AfricanCountryCatalogEntry[] = [
  {
    code: 'DZ',
    name: 'Algeria',
    flag: '🇩🇿',
    defaultCurrency: 'DZD',
    dialCode: '+213',
    phoneExample: '+213 551 23 45 67',
    region: 'North Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Algerie', 'Algiers'],
  },
  {
    code: 'AO',
    name: 'Angola',
    flag: '🇦🇴',
    defaultCurrency: 'AOA',
    dialCode: '+244',
    phoneExample: '+244 923 123 456',
    region: 'Southern Africa',
    localOperators: ['unitel_money', 'bank_transfer'],
    aliases: ['Luanda'],
  },
  {
    code: 'BJ',
    name: 'Benin',
    flag: '🇧🇯',
    defaultCurrency: 'XOF',
    dialCode: '+229',
    phoneExample: '+229 90 12 34 56',
    region: 'West Africa',
    localOperators: ['mtn_momo', 'moov_money'],
    aliases: ['Cotonou'],
  },
  {
    code: 'BW',
    name: 'Botswana',
    flag: '🇧🇼',
    defaultCurrency: 'BWP',
    dialCode: '+267',
    phoneExample: '+267 71 123 456',
    region: 'Southern Africa',
    localOperators: ['orange_money', 'bank_transfer'],
    aliases: ['Gaborone'],
  },
  {
    code: 'BF',
    name: 'Burkina Faso',
    flag: '🇧🇫',
    defaultCurrency: 'XOF',
    dialCode: '+226',
    phoneExample: '+226 70 12 34 56',
    region: 'West Africa',
    localOperators: ['orange_money', 'moov_money', 'wave'],
    aliases: ['Ouagadougou'],
  },
  {
    code: 'BI',
    name: 'Burundi',
    flag: '🇧🇮',
    defaultCurrency: 'BIF',
    dialCode: '+257',
    phoneExample: '+257 79 12 34 56',
    region: 'East Africa',
    localOperators: ['ecocash', 'bank_transfer'],
    aliases: ['Bujumbura'],
  },
  {
    code: 'CV',
    name: 'Cabo Verde',
    flag: '🇨🇻',
    defaultCurrency: 'CVE',
    dialCode: '+238',
    phoneExample: '+238 991 12 34',
    region: 'West Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Cape Verde', 'Praia'],
  },
  {
    code: 'CM',
    name: 'Cameroon',
    flag: '🇨🇲',
    defaultCurrency: 'XAF',
    dialCode: '+237',
    phoneExample: '+237 6 71 23 45 67',
    region: 'Central Africa',
    localOperators: ['mtn_momo', 'orange_money'],
    aliases: ['Cameroun', 'Douala', 'Yaounde'],
  },
  {
    code: 'CF',
    name: 'Central African Republic',
    flag: '🇨🇫',
    defaultCurrency: 'XAF',
    dialCode: '+236',
    phoneExample: '+236 70 12 34 56',
    region: 'Central Africa',
    localOperators: ['orange_money'],
    aliases: ['CAR', 'Bangui'],
  },
  {
    code: 'TD',
    name: 'Chad',
    flag: '🇹🇩',
    defaultCurrency: 'XAF',
    dialCode: '+235',
    phoneExample: '+235 63 12 34 56',
    region: 'Central Africa',
    localOperators: ['airtel_money', 'moov_money'],
    aliases: ['Tchad', 'Ndjamena'],
  },
  {
    code: 'KM',
    name: 'Comoros',
    flag: '🇰🇲',
    defaultCurrency: 'KMF',
    dialCode: '+269',
    phoneExample: '+269 321 23 45',
    region: 'East Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Moroni'],
  },
  {
    code: 'CG',
    name: 'Congo (Republic of the Congo)',
    flag: '🇨🇬',
    defaultCurrency: 'XAF',
    dialCode: '+242',
    phoneExample: '+242 06 123 4567',
    region: 'Central Africa',
    localOperators: ['mtn_momo', 'airtel_money'],
    aliases: ['Congo-Brazzaville', 'Brazzaville'],
  },
  {
    code: 'CD',
    name: 'Democratic Republic of the Congo',
    flag: '🇨🇩',
    defaultCurrency: 'CDF',
    dialCode: '+243',
    phoneExample: '+243 811 234 567',
    region: 'Central Africa',
    localOperators: ['mpesa', 'airtel_money', 'orange_money'],
    aliases: ['DRC', 'Congo-Kinshasa', 'Kinshasa', 'Lubumbashi'],
  },
  {
    code: 'CI',
    name: "Côte d'Ivoire",
    flag: '🇨🇮',
    defaultCurrency: 'XOF',
    dialCode: '+225',
    phoneExample: '+225 07 12 34 56 78',
    region: 'West Africa',
    localOperators: ['orange_money', 'mtn_momo', 'moov_money', 'wave'],
    aliases: ['Ivory Coast', 'Cote dIvoire', 'Abidjan'],
  },
  {
    code: 'DJ',
    name: 'Djibouti',
    flag: '🇩🇯',
    defaultCurrency: 'DJF',
    dialCode: '+253',
    phoneExample: '+253 77 12 34 56',
    region: 'East Africa',
    localOperators: ['bank_transfer'],
  },
  {
    code: 'EG',
    name: 'Egypt',
    flag: '🇪🇬',
    defaultCurrency: 'EGP',
    dialCode: '+20',
    phoneExample: '+20 10 1234 5678',
    region: 'North Africa',
    localOperators: ['fawry', 'instapay', 'orange_money', 'bank_transfer'],
    aliases: ['Cairo'],
  },
  {
    code: 'GQ',
    name: 'Equatorial Guinea',
    flag: '🇬🇶',
    defaultCurrency: 'XAF',
    dialCode: '+240',
    phoneExample: '+240 222 123 456',
    region: 'Central Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Malabo'],
  },
  {
    code: 'ER',
    name: 'Eritrea',
    flag: '🇪🇷',
    defaultCurrency: 'ERN',
    dialCode: '+291',
    phoneExample: '+291 7 123 456',
    region: 'East Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Asmara'],
  },
  {
    code: 'SZ',
    name: 'Eswatini',
    flag: '🇸🇿',
    defaultCurrency: 'SZL',
    dialCode: '+268',
    phoneExample: '+268 7612 3456',
    region: 'Southern Africa',
    localOperators: ['mtn_momo', 'bank_transfer'],
    aliases: ['Swaziland', 'Mbabane'],
  },
  {
    code: 'ET',
    name: 'Ethiopia',
    flag: '🇪🇹',
    defaultCurrency: 'ETB',
    dialCode: '+251',
    phoneExample: '+251 91 123 4567',
    region: 'East Africa',
    localOperators: ['telebirr', 'cbe_birr', 'mpesa'],
    aliases: ['Addis Ababa'],
  },
  {
    code: 'GA',
    name: 'Gabon',
    flag: '🇬🇦',
    defaultCurrency: 'XAF',
    dialCode: '+241',
    phoneExample: '+241 06 12 34 56',
    region: 'Central Africa',
    localOperators: ['airtel_money', 'moov_money'],
    aliases: ['Libreville'],
  },
  {
    code: 'GM',
    name: 'Gambia',
    flag: '🇬🇲',
    defaultCurrency: 'GMD',
    dialCode: '+220',
    phoneExample: '+220 301 2345',
    region: 'West Africa',
    localOperators: ['wave', 'bank_transfer'],
    aliases: ['The Gambia', 'Banjul'],
  },
  {
    code: 'GH',
    name: 'Ghana',
    flag: '🇬🇭',
    defaultCurrency: 'GHS',
    dialCode: '+233',
    phoneExample: '+233 24 123 4567',
    region: 'West Africa',
    localOperators: ['mtn_momo', 'airtel_money', 'tigo_pesa'],
    aliases: ['Accra', 'Kumasi', 'Telecel Cash', 'AT Money'],
  },
  {
    code: 'GN',
    name: 'Guinea',
    flag: '🇬🇳',
    defaultCurrency: 'GNF',
    dialCode: '+224',
    phoneExample: '+224 621 12 34 56',
    region: 'West Africa',
    localOperators: ['orange_money', 'mtn_momo'],
    aliases: ['Conakry'],
  },
  {
    code: 'GW',
    name: 'Guinea-Bissau',
    flag: '🇬🇼',
    defaultCurrency: 'XOF',
    dialCode: '+245',
    phoneExample: '+245 955 123 456',
    region: 'West Africa',
    localOperators: ['orange_money', 'mtn_momo'],
    aliases: ['Bissau'],
  },
  {
    code: 'KE',
    name: 'Kenya',
    flag: '🇰🇪',
    defaultCurrency: 'KES',
    dialCode: '+254',
    phoneExample: '+254 712 345 678',
    region: 'East Africa',
    localOperators: ['mpesa', 'airtel_money', 'equitel'],
    aliases: ['Nairobi', 'Mombasa', 'Safaricom'],
  },
  {
    code: 'LS',
    name: 'Lesotho',
    flag: '🇱🇸',
    defaultCurrency: 'LSL',
    dialCode: '+266',
    phoneExample: '+266 5012 3456',
    region: 'Southern Africa',
    localOperators: ['mpesa', 'ecocash'],
    aliases: ['Maseru'],
  },
  {
    code: 'LR',
    name: 'Liberia',
    flag: '🇱🇷',
    defaultCurrency: 'LRD',
    dialCode: '+231',
    phoneExample: '+231 77 012 3456',
    region: 'West Africa',
    localOperators: ['mtn_momo', 'orange_money'],
    aliases: ['Monrovia', 'Lonestar'],
  },
  {
    code: 'LY',
    name: 'Libya',
    flag: '🇱🇾',
    defaultCurrency: 'LYD',
    dialCode: '+218',
    phoneExample: '+218 91 234 5678',
    region: 'North Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Tripoli'],
  },
  {
    code: 'MG',
    name: 'Madagascar',
    flag: '🇲🇬',
    defaultCurrency: 'MGA',
    dialCode: '+261',
    phoneExample: '+261 32 12 345 67',
    region: 'Southern Africa',
    localOperators: ['mvola', 'airtel_money', 'orange_money'],
    aliases: ['Antananarivo'],
  },
  {
    code: 'MW',
    name: 'Malawi',
    flag: '🇲🇼',
    defaultCurrency: 'MWK',
    dialCode: '+265',
    phoneExample: '+265 991 234 567',
    region: 'Southern Africa',
    localOperators: ['airtel_money', 'tnm_mpamba'],
    aliases: ['Lilongwe', 'Blantyre'],
  },
  {
    code: 'ML',
    name: 'Mali',
    flag: '🇲🇱',
    defaultCurrency: 'XOF',
    dialCode: '+223',
    phoneExample: '+223 70 12 34 56',
    region: 'West Africa',
    localOperators: ['orange_money', 'moov_money', 'wave'],
    aliases: ['Bamako'],
  },
  {
    code: 'MR',
    name: 'Mauritania',
    flag: '🇲🇷',
    defaultCurrency: 'MRU',
    dialCode: '+222',
    phoneExample: '+222 22 12 34 56',
    region: 'North Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Nouakchott'],
  },
  {
    code: 'MU',
    name: 'Mauritius',
    flag: '🇲🇺',
    defaultCurrency: 'MUR',
    dialCode: '+230',
    phoneExample: '+230 5251 2345',
    region: 'Southern Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Port Louis'],
  },
  {
    code: 'MA',
    name: 'Morocco',
    flag: '🇲🇦',
    defaultCurrency: 'MAD',
    dialCode: '+212',
    phoneExample: '+212 612 345 678',
    region: 'North Africa',
    localOperators: ['orange_money', 'inwi_money', 'bank_transfer'],
    aliases: ['Maroc', 'Casablanca', 'Rabat'],
  },
  {
    code: 'MZ',
    name: 'Mozambique',
    flag: '🇲🇿',
    defaultCurrency: 'MZN',
    dialCode: '+258',
    phoneExample: '+258 82 123 4567',
    region: 'Southern Africa',
    localOperators: ['mpesa', 'bank_transfer'],
    aliases: ['Maputo', 'e-Mola'],
  },
  {
    code: 'NA',
    name: 'Namibia',
    flag: '🇳🇦',
    defaultCurrency: 'NAD',
    dialCode: '+264',
    phoneExample: '+264 81 123 4567',
    region: 'Southern Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Windhoek'],
  },
  {
    code: 'NE',
    name: 'Niger',
    flag: '🇳🇪',
    defaultCurrency: 'XOF',
    dialCode: '+227',
    phoneExample: '+227 96 12 34 56',
    region: 'West Africa',
    localOperators: ['airtel_money', 'moov_money'],
    aliases: ['Niamey'],
  },
  {
    code: 'NG',
    name: 'Nigeria',
    flag: '🇳🇬',
    defaultCurrency: 'NGN',
    dialCode: '+234',
    phoneExample: '+234 803 123 4567',
    region: 'West Africa',
    localOperators: ['bank_transfer', 'opay', 'palmpay', 'mtn_momo'],
    aliases: ['Lagos', 'Abuja'],
  },
  {
    code: 'RW',
    name: 'Rwanda',
    flag: '🇷🇼',
    defaultCurrency: 'RWF',
    dialCode: '+250',
    phoneExample: '+250 788 123 456',
    region: 'East Africa',
    localOperators: ['mtn_momo', 'airtel_money'],
    aliases: ['Kigali'],
  },
  {
    code: 'ST',
    name: 'São Tomé and Príncipe',
    flag: '🇸🇹',
    defaultCurrency: 'STN',
    dialCode: '+239',
    phoneExample: '+239 990 1234',
    region: 'Central Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Sao Tome and Principe'],
  },
  {
    code: 'SN',
    name: 'Senegal',
    flag: '🇸🇳',
    defaultCurrency: 'XOF',
    dialCode: '+221',
    phoneExample: '+221 77 123 45 67',
    region: 'West Africa',
    localOperators: ['wave', 'orange_money', 'bank_transfer'],
    aliases: ['Dakar'],
  },
  {
    code: 'SC',
    name: 'Seychelles',
    flag: '🇸🇨',
    defaultCurrency: 'SCR',
    dialCode: '+248',
    phoneExample: '+248 2 510 123',
    region: 'East Africa',
    localOperators: ['airtel_money', 'bank_transfer'],
    aliases: ['Victoria'],
  },
  {
    code: 'SL',
    name: 'Sierra Leone',
    flag: '🇸🇱',
    defaultCurrency: 'SLE',
    dialCode: '+232',
    phoneExample: '+232 76 123 456',
    region: 'West Africa',
    localOperators: ['orange_money', 'bank_transfer'],
    aliases: ['Freetown', 'Afrimoney'],
  },
  {
    code: 'SO',
    name: 'Somalia',
    flag: '🇸🇴',
    defaultCurrency: 'SOS',
    dialCode: '+252',
    phoneExample: '+252 61 512 3456',
    region: 'East Africa',
    localOperators: ['evc_plus'],
    aliases: ['Mogadishu'],
  },
  {
    code: 'ZA',
    name: 'South Africa',
    flag: '🇿🇦',
    defaultCurrency: 'ZAR',
    dialCode: '+27',
    phoneExample: '+27 82 123 4567',
    region: 'Southern Africa',
    localOperators: ['bank_transfer', 'mtn_momo'],
    aliases: ['Johannesburg', 'Cape Town', 'Ozow', 'Capitec'],
  },
  {
    code: 'SS',
    name: 'South Sudan',
    flag: '🇸🇸',
    defaultCurrency: 'SSP',
    dialCode: '+211',
    phoneExample: '+211 912 123 456',
    region: 'East Africa',
    localOperators: ['mtn_momo'],
    aliases: ['Juba'],
  },
  {
    code: 'SD',
    name: 'Sudan',
    flag: '🇸🇩',
    defaultCurrency: 'SDG',
    dialCode: '+249',
    phoneExample: '+249 91 123 4567',
    region: 'North Africa',
    localOperators: ['bank_transfer'],
    aliases: ['Khartoum'],
  },
  {
    code: 'TZ',
    name: 'Tanzania',
    flag: '🇹🇿',
    defaultCurrency: 'TZS',
    dialCode: '+255',
    phoneExample: '+255 712 345 678',
    region: 'East Africa',
    localOperators: ['mpesa', 'tigo_pesa', 'airtel_money', 'halopesa'],
    aliases: ['Dar es Salaam', 'Zanzibar', 'Vodacom', 'Mixx'],
  },
  {
    code: 'TG',
    name: 'Togo',
    flag: '🇹🇬',
    defaultCurrency: 'XOF',
    dialCode: '+228',
    phoneExample: '+228 90 12 34 56',
    region: 'West Africa',
    localOperators: ['tmoney', 'flooz', 'moov_money'],
    aliases: ['Lome'],
  },
  {
    code: 'TN',
    name: 'Tunisia',
    flag: '🇹🇳',
    defaultCurrency: 'TND',
    dialCode: '+216',
    phoneExample: '+216 20 123 456',
    region: 'North Africa',
    localOperators: ['d17', 'bank_transfer'],
    aliases: ['Tunis'],
  },
  {
    code: 'UG',
    name: 'Uganda',
    flag: '🇺🇬',
    defaultCurrency: 'UGX',
    dialCode: '+256',
    phoneExample: '+256 760 000 000',
    region: 'East Africa',
    localOperators: ['mtn_momo', 'airtel_money'],
    aliases: ['Kampala', 'Entebbe'],
  },
  {
    code: 'ZM',
    name: 'Zambia',
    flag: '🇿🇲',
    defaultCurrency: 'ZMW',
    dialCode: '+260',
    phoneExample: '+260 97 123 4567',
    region: 'Southern Africa',
    localOperators: ['mtn_momo', 'airtel_money', 'zamtel_kwacha'],
    aliases: ['Lusaka'],
  },
  {
    code: 'ZW',
    name: 'Zimbabwe',
    flag: '🇿🇼',
    defaultCurrency: 'ZWL',
    dialCode: '+263',
    phoneExample: '+263 77 123 4567',
    region: 'Southern Africa',
    localOperators: ['ecocash', 'bank_transfer'],
    aliases: ['Harare', 'ZiG'],
  },
  {
    code: 'EH',
    name: 'Western Sahara',
    flag: '🇪🇭',
    defaultCurrency: 'MAD',
    dialCode: '+212',
    phoneExample: '+212 612 345 678',
    region: 'North Africa',
    localOperators: ['bank_transfer'],
    isOptionalTerritory: true,
    aliases: ['Sahrawi'],
  },
];

export const AFRICAN_COUNTRIES_BY_CODE: Record<string, AfricanCountryCatalogEntry> =
  Object.fromEntries(AFRICAN_COUNTRIES_CATALOG.map((c) => [c.code, c]));

export const SOVEREIGN_AFRICAN_CODES = new Set(
  AFRICAN_COUNTRIES_CATALOG.filter((c) => !c.isOptionalTerritory).map((c) => c.code),
);

export function getAfricanCountryEntry(
  code?: string | null,
  includeWesternSahara = true,
): AfricanCountryCatalogEntry | null {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return null;
  const entry = AFRICAN_COUNTRIES_BY_CODE[clean];
  if (!entry) return null;
  if (entry.isOptionalTerritory && !includeWesternSahara) return null;
  return entry;
}

export function getAfricanCountries(includeWesternSahara = false): AfricanCountryCatalogEntry[] {
  return AFRICAN_COUNTRIES_CATALOG.filter(
    (c) => includeWesternSahara || !c.isOptionalTerritory,
  );
}

export function getExamplePhoneForCountry(countryCode: string): string {
  const clean = String(countryCode || '').trim().toUpperCase();
  const entry = AFRICAN_COUNTRIES_BY_CODE[clean];
  const libRegion = (clean === 'EH' ? 'MA' : clean) as CountryCode;
  try {
    if (isSupportedCountry(libRegion)) {
      const ex = getExampleNumber(libRegion, examples);
      if (ex) return ex.formatInternational();
    }
  } catch {
    // fall back to curated catalog example
  }
  return entry?.phoneExample || '+256 760 000 000';
}

export function getNationalExamplePhoneForCountry(countryCode: string): string {
  const clean = String(countryCode || '').trim().toUpperCase();
  const entry = AFRICAN_COUNTRIES_BY_CODE[clean];
  const libRegion = (clean === 'EH' ? 'MA' : clean) as CountryCode;
  try {
    if (isSupportedCountry(libRegion)) {
      const ex = getExampleNumber(libRegion, examples);
      if (ex) return ex.formatNational();
    }
  } catch {
    // fall back to stripping dial code from catalog example
  }
  if (entry?.phoneExample && entry.dialCode) {
    return entry.phoneExample.replace(entry.dialCode, '').trim();
  }
  return '0760 000 000';
}

export interface PhoneValidationResult {
  valid: boolean;
  e164: string | null;
  nationalFormatted: string | null;
  internationalFormatted: string | null;
  error: string | null;
}

/**
 * Validates customer phone number against the selected African country's numbering plan
 * using libphonenumber-js. Never allows mismatched country numbers when countryCode is selected.
 */
export function validateCountryPhoneNumber(
  rawPhone: string,
  countryCode?: string | null,
): PhoneValidationResult {
  const trimmed = String(rawPhone || '').trim();
  const cleanCode = String(countryCode || '').trim().toUpperCase();
  const countryEntry = AFRICAN_COUNTRIES_BY_CODE[cleanCode];

  if (!countryEntry) {
    return {
      valid: false,
      e164: null,
      nationalFormatted: null,
      internationalFormatted: null,
      error: 'Select your country before entering your phone number.',
    };
  }

  if (!trimmed) {
    return {
      valid: false,
      e164: null,
      nationalFormatted: null,
      internationalFormatted: null,
      error: `Enter a valid ${countryEntry.name} phone number (e.g. ${countryEntry.phoneExample}).`,
    };
  }

  // Western Sahara (EH) shares +212 numbering with Morocco in ITU/libphonenumber
  const libCountry = (cleanCode === 'EH' ? 'MA' : cleanCode) as CountryCode;

  if (!isSupportedCountry(libCountry)) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return {
        valid: false,
        e164: null,
        nationalFormatted: null,
        internationalFormatted: null,
        error: `Enter a valid ${countryEntry.name} phone number starting with ${countryEntry.dialCode}.`,
      };
    }
    const dialDigits = countryEntry.dialCode.replace(/\D/g, '');
    const normalized = digits.startsWith(dialDigits) ? `+${digits}` : `${countryEntry.dialCode}${digits.replace(/^0+/, '')}`;
    return {
      valid: true,
      e164: normalized,
      nationalFormatted: trimmed,
      internationalFormatted: normalized,
      error: null,
    };
  }

  const normalizedInput = trimmed.startsWith('00') ? `+${trimmed.slice(2)}` : trimmed;
  const parsed = parsePhoneNumberFromString(normalizedInput, libCountry);

  if (!parsed || !parsed.isValid()) {
    return {
      valid: false,
      e164: null,
      nationalFormatted: null,
      internationalFormatted: null,
      error: `Please enter a valid ${countryEntry.name} (${countryEntry.dialCode}) phone number, e.g. ${getExamplePhoneForCountry(cleanCode)}.`,
    };
  }

  // Reject numbers explicitly entered with another country's international code
  if (parsed.country && parsed.country !== libCountry) {
    // Allow EH <-> MA shared +212 calling zone
    if (!(cleanCode === 'EH' && parsed.country === 'MA')) {
      return {
        valid: false,
        e164: null,
        nationalFormatted: null,
        internationalFormatted: null,
        error: `That number belongs to ${parsed.country}, not ${countryEntry.name} (${countryEntry.dialCode}). Switch country or enter a ${countryEntry.name} number.`,
      };
    }
  }

  return {
    valid: true,
    e164: parsed.number,
    nationalFormatted: parsed.formatNational(),
    internationalFormatted: parsed.formatInternational(),
    error: null,
  };
}
