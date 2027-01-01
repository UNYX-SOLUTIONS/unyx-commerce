export type UserRole = "SUPER_ADMIN" | "CLIENT_ADMIN";

export type TenantStatus = "ACTIVE" | "PENDING" | "SUSPENDED";

export type SiteStatus = "ACTIVE" | "PENDING" | "SUSPENDED";
export type SiteEnvironment = "DEVELOPMENT" | "STAGING" | "PRODUCTION";
export type ModuleProfile = "INFORMATIONAL" | "DIGITAL_STORE" | "PHYSICAL_STORE" | "SERVICES" | "BOOKINGS" | "MIXED" | "CUSTOM";
export type PlatformModuleKey =
  | "CMS"
  | "CATALOG"
  | "DIGITAL_PRODUCTS"
  | "PHYSICAL_PRODUCTS"
  | "SERVICES"
  | "BOOKINGS"
  | "PAYMENTS"
  | "NOTIFICATIONS"
  | "BUYER_MANAGEMENT"
  | "DIGITAL_DELIVERY";

export interface SiteModuleState {
  profile: ModuleProfile;
  modules: Record<PlatformModuleKey, boolean>;
}

export interface TenantSite {
  id: string;
  name: string;
  slug: string | null;
  domain: string | null;
  allowedOrigins?: string[];
  locale?: string;
  timezone?: string;
  currency?: string;
  environment?: SiteEnvironment;
  status: SiteStatus;
  modules?: SiteModuleState;
  moduleConfigSource?: "site" | "legacy";
}

export interface TenantSummary {
  id: string;
  name: string;
  legalName: string | null;
  taxId: string | null;
  slug: string;
  contactEmail: string | null;
  contactPhone: string | null;
  country: string;
  currency: string;
  timezone: string;
  status: TenantStatus;
  sites: TenantSite[];
  usersCount: number;
  adminsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditEntry {
  id: string;
  action: string;
  tenantId: string | null;
  siteId: string | null;
  actorUserId: string | null;
  targetUserId: string | null;
  metadata: unknown;
  createdAt: string;
}

export interface TenantAdminDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  tenantId: string | null;
  lastAccessTokenAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAccessLinkDto {
  admin: TenantAdminDto;
  activationUrl: string;
  expiresAt: string;
  delivery: "MANUAL_LINK";
  emailSent: false;
  notice: string;
}

export interface StorefrontCredentialDto {
  id: string;
  name: string;
  keyPrefix: string;
  status: "ACTIVE" | "REVOKED";
  allowedOrigins: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface StorefrontCredentialIssuedDto {
  credential: StorefrontCredentialDto;
  publicKey: string;
  secretOnce: string;
  notice: string;
}

export interface PlatformModuleProfileDto {
  id: ModuleProfile;
  label: string;
  description: string;
  modules: Record<PlatformModuleKey, boolean>;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId: string | null;
  tenant: Pick<TenantSummary, "id" | "name" | "slug"> | null;
}

export interface SuperAdminStats {
  tenantsTotal: number;
  tenantsActive: number;
  sitesTotal: number;
  clientAdminsTotal: number;
  modulesPending: number;
}

export interface SuperAdminDashboard {
  stats: SuperAdminStats;
  tenants: TenantSummary[];
}

export type ModuleImplementationStatus = "PENDING";

export interface PlatformModule {
  key: string;
  group: string;
  label: string;
  route: string;
  status: ModuleImplementationStatus;
}

export interface BookingDashboardIndicators {
  today: number;
  upcoming: number;
  pendingPayment: number;
  confirmed: number;
  rescheduled: number;
  completed: number;
  cancelled: number;
  noShow: number;
  expired: number;
  pendingResolution: number;
  occupancyMinutesNext30Days: number;
}

export interface TenantDashboard {
  tenant: TenantSummary;
  modules: PlatformModule[];
  bookings?: {
    indicators: BookingDashboardIndicators;
    byService: Array<{ serviceId: string; serviceName: string; count: number }>;
    revenue: {
      sandboxPaidCents: number;
      productionPaidCents: number;
      realOperationsPaidCents: number;
      note: string;
    };
  };
  generatedAt: string;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}

/* =========================================================
 * CMS - Tipos compartidos
 * ========================================================= */

export type PageStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export type MediaKind = "IMAGE" | "DOCUMENT";

export type MenuLocation = "HEADER" | "FOOTER";

export type MenuLinkType = "INTERNAL" | "EXTERNAL";

export type HeroCtaTarget =
  | { type: "none" }
  | { type: "section"; sectionKey: string }
  | { type: "page"; slug: string }
  | { type: "external"; url: string };

export interface HeroProps {
  headline: string;
  description: string;
  desktopImageId: string | null;
  mobileImageId: string | null;
  focalPoint: { x: number; y: number };
  imageFit: "cover" | "contain";
  decorativeStar: boolean;
  cta: { label: string; target: HeroCtaTarget };
  backgroundColor: string;
  gradient: { enabled: boolean; from: string; to: string; angle: number };
}

export interface HeroBlock {
  id: string;
  type: "hero";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: HeroProps;
}

export interface WordsBarBlock {
  id: string;
  type: "wordsBar";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: {
    words: string[];
    separator: string;
    textColor: string;
    backgroundColor: string;
    gradient: { enabled: boolean; from: string; to: string; angle: number };
    animationEnabled: boolean;
    animationDurationSec: number;
  };
}

export interface AboutBlock {
  id: string;
  type: "about";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: {
    eyebrow: string;
    title: string;
    bio: string;
    primaryImageId: string | null;
    secondaryImageId: string | null;
    primaryFocalPoint: { x: number; y: number };
    secondaryFocalPoint: { x: number; y: number };
    imageFit: "cover" | "contain";
    cta: { label: string; target: HeroCtaTarget };
    showStamp: boolean;
    stampText: string;
  };
}

export interface AdvisoryBlock {
  id: string;
  type: "advisory";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: {
    eyebrow: string;
    title: string;
    description: string;
    highlight: string;
    showStar: boolean;
    steps: Array<{ number: string; title: string }>;
    services: Array<{
      slug: string;
      imageMediaId: string | null;
      focalPoint: { x: number; y: number };
    }>;
  };
}

export interface ShopBlock {
  id: string;
  type: "shop";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: {
    eyebrow: string;
    title: string;
    subtitle: string;
    description: string;
    cta: { label: string; target: HeroCtaTarget };
    guides: Array<{
      guideId: string;
      imageMediaId: string | null;
      focalPoint: { x: number; y: number };
    }>;
  };
}

export interface NewsletterBlock {
  id: string;
  type: "newsletter";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: {
    eyebrow: string;
    title: string;
    description: string;
    emailPlaceholder: string;
    buttonText: string;
    showContactLinks: boolean;
  };
}

export interface LegalDocumentBlock {
  id: string;
  type: "legalDocument";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: { eyebrow: string; markdown: string };
}

export interface PageIntroBlock {
  id: string;
  type: "pageIntro";
  schemaVersion: 1;
  position: number;
  visible: boolean;
  props: {
    eyebrow: string;
    title: string;
    description: string;
    primaryCta: { label: string; target: HeroCtaTarget };
    secondaryCta: { label: string; target: HeroCtaTarget };
    imageMediaId: string | null;
    imageAlt: string;
    note: string;
  };
}

export type CmsBlock =
  | HeroBlock
  | WordsBarBlock
  | AboutBlock
  | AdvisoryBlock
  | ShopBlock
  | NewsletterBlock
  | LegalDocumentBlock
  | PageIntroBlock;

export interface MediaOptimizationDto {
  status: "OPTIMIZED" | "ORIGINAL_ONLY" | "FALLBACK" | "PENDING" | "ERROR" | "NOT_AVAILABLE";
  provider: string;
  originalSizeBytes: number;
  optimizedSizeBytes: number;
  originalWidth: number | null;
  originalHeight: number | null;
  optimizedWidth: number | null;
  optimizedHeight: number | null;
  originalMimeType: string;
  deliveredMimeType: string;
  reductionPercent: number;
  physicalSizeBytes: number | null;
  physicalSavingsBytes: number | null;
  originalRetained: boolean;
  fallbackReason: string | null;
  primaryRepresentation: string | null;
  fallbackUsed: boolean;
}

export interface MediaAssetDto {
  id: string;
  fileName: string;
  originalName: string;
  url: string;
  mimeType: string;
  kind: MediaKind;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  altText: string;
  checksum: string;
  createdAt: string;
  updatedAt: string;
  optimization: MediaOptimizationDto;
  references?: MediaReference[];
  storageCleanupPending?: boolean;
  storageCleanupMessage?: string;
}

export interface MediaReference {
  kind: "page" | "theme";
  label: string;
  revision: "draft" | "published" | "theme";
  pageId?: string;
  pageTitle?: string;
  pageSlug?: string;
  sectionId?: string;
  sectionLabel?: string;
}

export interface SeoDto {
  title: string;
  description: string;
  ogImageMediaId: string | null;
  canonicalUrl: string;
  indexable: boolean;
}

export interface PageSummaryDto {
  id: string;
  title: string;
  slug: string;
  path: string;
  status: PageStatus;
  publishedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  hasUnpublishedChanges: boolean;
  sectionsCount: number;
  seo?: SeoDto;
}

export interface HeaderGlobalDto {
  brandText: string;
  logoMediaId: string | null;
  showAccount: boolean;
  showCart: boolean;
  showMenuButton: boolean;
}

export interface FooterGlobalDto {
  brandTagline: string;
  contactEmail: string;
  instagramUrl: string;
  tiktokUrl: string;
  exploreTitle: string;
  connectTitle: string;
  signatureText: string;
  copyrightText: string;
  legalLinks: Array<{ label: string; href: string }>;
  developerName: string;
  developerUrl: string;
  showDeveloperCredit: boolean;
}

export interface GlobalContentDto<T = unknown> {
  key: "HEADER" | "FOOTER" | "SEO";
  draft: T;
  published: T | null;
  hasUnpublishedChanges: boolean;
  draftRevisionId: string | null;
  publishedRevisionId: string | null;
  revisions: Array<{ id: string; version: number; isDraft: boolean; isPublished: boolean; createdAt: string; createdByName: string | null }>;
}

export interface PageRevisionDto {
  id: string;
  pageId: string;
  version: number;
  schemaVersion: number;
  title: string;
  blocks: CmsBlock[];
  createdAt: string;
  createdByName: string | null;
}

export interface PageRevisionSummaryDto {
  id: string;
  version: number;
  title: string;
  createdAt: string;
  createdByName: string | null;
  isDraft: boolean;
  isPublished: boolean;
}

export interface PageDetailDto {
  page: PageSummaryDto;
  draftRevision: PageRevisionDto;
  publishedRevision: PageRevisionDto | null;
  hasUnpublishedChanges: boolean;
  revisions: PageRevisionSummaryDto[];
  assets: Record<string, MediaAssetDto>;
}

export interface ThemeDto {
  id: string;
  siteId: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  mutedTextColor: string;
  headingFont: string;
  bodyFont: string;
  buttonStyle: "solid" | "outline" | "pill";
  borderRadiusPx: number;
  sectionSpacingPx: number;
  logoMediaId: string | null;
  faviconMediaId: string | null;
  logo: MediaAssetDto | null;
  favicon: MediaAssetDto | null;
  revision: number;
  updatedAt: string;
}

export interface MenuItemDto {
  id: string;
  label: string;
  linkType: MenuLinkType;
  target: string;
  position: number;
  visible: boolean;
}

export interface MenuDto {
  id: string;
  siteId: string;
  location: MenuLocation;
  name: string;
  revision: number;
  updatedAt: string;
  items: MenuItemDto[];
}

export interface MenusByLocationDto {
  header: MenuDto;
  footer: MenuDto;
}

export interface StorefrontSiteDto {
  site: {
    id: string;
    name: string;
    slug: string;
    domain: string | null;
  };
  theme: ThemeDto;
  menus: {
    header: { location: "HEADER"; items: MenuItemDto[] };
    footer: { location: "FOOTER"; items: MenuItemDto[] };
  };
}

export interface StorefrontPageDto {
  site: StorefrontSiteDto["site"];
  theme: ThemeDto;
  page: {
    id: string;
    title: string;
    slug: string;
    publishedAt: string | null;
    revision: {
      version: number;
      schemaVersion: number;
      blocks: CmsBlock[];
      createdAt: string;
    };
    assets: Record<string, MediaAssetDto>;
  };
}

export interface StorefrontMenuDto {
  location: MenuLocation;
  items: MenuItemDto[];
}
