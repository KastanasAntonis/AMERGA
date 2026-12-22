export type ProjectStatus = "Ενεργό" | "Σε Δημοπράτηση" | "Αναμονή Υπογραφής" | "Ολοκληρωμένο";

export type ProjectPhase =
  | "Μελέτη & Τεύχη"
  | "Δημοπράτηση (ΕΣΗΔΗΣ)"
  | "Ανάθεση / Υπογραφή"
  | "Εκτέλεση Εργασιών"
  | "Α.Π.Ε. / Επιμετρήσεις"
  | "Προσωρινή / Οριστική Παραλαβή";

export type MilestoneStatus = "Ολοκληρώθηκε" | "Σε Εξέλιξη" | "Εκκρεμεί" | "Εκπρόθεσμο";

export interface PriceAnalysisComponent {
  id: string;
  category: "Εργασία" | "Υλικά" | "Μηχανήματα" | "Μεταφορές" | "Λοιπά";
  description: string;
  unit: string;
  quantity: number;
  unitCost: number;
}

export type BudgetTier = "auto" | "under_1_5m" | "1_5m_to_5m" | "over_5m" | "over_10m";

export interface BoqItem {
  id: string;
  code: string;
  description: string;
  unit: string;
  contractQty: number;
  prevCertifiedQty: number;
  currentQty: number;
  unitPrice: number;
  priceUnder1_5M?: number;
  price1_5MTo5M?: number;
  priceOver5M?: number;
  priceOver10M?: number;
  revisionCode?: string;
  revisionPrice?: number;
  takeoffReference?: string;
  transportFlag?: string;
  workCategory?: string;
  technicalDescription?: string;
  detailedTariffText?: string;
  priceAnalysis?: PriceAnalysisComponent[];
}

export interface ProjectMilestone {
  id: string;
  title: string;
  articleRef: string;
  dueDate: string;
  status: MilestoneStatus;
  notes: string;
}

export interface GeneratedDocRecord {
  id: string;
  documentType: string;
  createdAt: string;
  content: string;
}

export interface MeasurementRow {
  id: string;
  boqItemId: string;
  phase: "prometrisi" | "epimetrisi";
  location: string;
  sign: 1 | -1;
  count: number | null;
  length: number | null;
  width: number | null;
  height: number | null;
  sourceTag?: string;
}

export interface LibraryArticle {
  id: string;
  code: string;
  category: string;
  subcategory?: string;
  groupCode?: string;
  subgroupCode?: string;
  transportFlag?: string;
  description: string;
  unit: string;
  unitPrice: number;
  priceUnder1_5M?: number;
  price1_5MTo5M?: number;
  priceOver5M?: number;
  priceOver10M?: number;
  revisionCode?: string;
  revisionPrice?: number;
  sourceLibrary: string;
  technicalDescription?: string;
  detailedTariffText?: string;
  priceAnalysis?: PriceAnalysisComponent[];
}

export interface ArticleScheduleConfig {
  unit: "days" | "weeks" | "months";
  totalCols: number;
  startMonthIndex: number; // 0 = Ιανουάριος ... 11 = Δεκέμβριος
  startDay: number;
  prepCells: number[]; // Top peach bar (Προετοιμασία / Μελέτη)
  prepSecondaryCells: number[]; // Second amber bar (Αδειοδοτήσεις / Οργάνωση)
  articleCells: Record<string, number[]>; // boqItemId -> active column indices
  correctionCells: number[]; // Red row (Διορθώσεις / Επιμετρήσεις)
  paymentCells: number[]; // Green row (Πληρωμές / Λογαριασμοί)
}

export interface PublicWorkProject {
  id: string;
  title: string;
  category: "Οδοποιία" | "Κτιριακά" | "Υδραυλικά" | "Η/Μ & Φωτισμός" | "Περιβάλλων Χώρος";
  authority: string;
  khmdisCode: string;
  esidisCode: string;
  cpv: string;
  contractor: string;
  contractorAfm: string;
  supervisor: string;
  studyBudget: number;
  budgetTier?: BudgetTier;
  discountPercent: number;
  geoePercent: number;
  geoeIncludedInPrices: boolean;
  contingenciesPercent: number;
  aekkAmount?: number;
  archaeologyAmount?: number;
  revisionMode?: "percent" | "amount";
  revisionPercent?: number;
  revisionAmount?: number;
  vatPercent: number;
  withholdingPercent: number;
  contractDate: string;
  endDate: string;
  durationDays: number;
  status: ProjectStatus;
  phase?: ProjectPhase;
  accountNumber: number;
  workCategories?: string[];
  boqItems: BoqItem[];
  measurements?: MeasurementRow[];
  milestones: ProjectMilestone[];
  savedDocuments: GeneratedDocRecord[];
  articleSchedule?: ArticleScheduleConfig;
}

export interface OrganizationSettings {
  name: string;
  department: string;
  address: string;
  afm: string;
  departmentHead: string;
  defaultSupervisor: string;
  defaultVatPercent: number;
  defaultGeoePercent: number;
  defaultWithholdingPercent: number;
}

export interface TenderAnalysisResult {
  summary: string;
  estimatedBudget: string;
  awardCriterion: string;
  guaranteeParticipation: string;
  guaranteePerformance: string;
  deadlines: string[];
  requiredQualifications: string[];
  risksAndTraps: string[];
  submissionChecklist: string[];
}

export type ActiveTab =
  | "overview"
  | "libraries"
  | "cad"
  | "takeoffs"
  | "billing"
  | "documents"
  | "tender"
  | "schedule"
  | "settings"
  | "admin";

export type CadUnit = "m" | "cm" | "mm";

export type CadMeasureMode = "length" | "area" | "volume" | "count";

export interface CadLayerMapping {
  layerName: string;
  enabled: boolean;
  boqItemId?: string;
  articleCode?: string;
  mode: CadMeasureMode;
  widthOrFactor: number;
  heightOrDepth: number;
  blockFilter?: string;
  segmentPrefix?: string;
}

export type LicenseStatus = "available" | "active" | "suspended";

export interface LicenseRecord {
  code: string;
  status: LicenseStatus;
  planName: string;
  durationDays: number;
  customerNote: string;
  assignedUid: string;
  assignedEmail: string;
  deviceId: string;
  enforceDeviceLock: boolean;
  createdByUid: string;
  createdAtMs: number;
  activatedAtMs: number | null;
  expiresAtMs: number | null;
  updatedAtMs: number;
}

export interface UserProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  afm: string;
  phone: string;
  activeLicenseCode: string;
  role: "user" | "admin";
  lastDeviceId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

