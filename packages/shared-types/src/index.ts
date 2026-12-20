export type UserRole = "SUPER_ADMIN" | "CLIENT_ADMIN";

export type TenantStatus = "ACTIVE" | "PENDING" | "SUSPENDED";

export type SiteStatus = "ACTIVE" | "PENDING";

export interface TenantSite {
  id: string;
  name: string;
  domain: string | null;
  status: SiteStatus;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  contactEmail: string | null;
  status: TenantStatus;
  sites: TenantSite[];
  usersCount: number;
  createdAt: string;
  updatedAt: string;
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

export interface TenantDashboard {
  tenant: TenantSummary;
  modules: PlatformModule[];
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

export type CmsBlock = HeroBlock;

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
  references?: MediaReference[];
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
