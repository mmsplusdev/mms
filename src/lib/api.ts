import type {
  CreditTransferCheck,
  CreditTransferResult,
  PaymentStatus,
  AdCopyRequest,
  AdCopyResult,
  BusinessBlurbRequest,
  BusinessBlurbResult,
  AdAccount,
  AdAccountEvent,
  AdBilling,
  AdBusinessCategory,
  AdDocument,
  AdminAdAnalytics,
  AdminPremiumData,
  AdminUserRow,
  AdOverview,
  AdRefundRequest,
  AdRiskSignal,
  AdTransactionRow,
  AiAdminData,
  AiAssessment,
  AiAssistAction,
  AiAssistResult,
  AiCoverImage,
  AiEditorReview,
  AiProviderDto,
  PremiumPlan,
  PremiumView,
  Receipt,
  AdSlot,
  AppealRecord,
  Campaign,
  CampaignInput,
  CampaignKind,
  CampaignReport,
  ContentReportRow,
  ContentType,
  FollowedCreator,
  MediaAssetDto,
  NotificationItem,
  NotificationPrefs,
  AdminEmailsData,
  EmailPreferencesView,
  Placement,
  PrivacyRequestRow,
  PrivacyStatus,
  ReadingHistoryItem,
  ReportReason,
  StaffRole,
  SupportTicket,
  SupportTicketDetail,
  TicketCategory,
  VideoInput,
  GalleryItem,
  AccessType,
  AdminArticleRow,
  AdminCommentRow,
  AdminOverviewData,
  AdminReport,
  AdminSettings,
  ArticleCategory,
  ArticleComment,
  ArticleDetail,
  ArticleStatus,
  ArticleSummary,
  AuditLogEntry,
  AuthorProfile,
  Bank,
  CreatorDashboardData,
  CreditLedgerEntry,
  CreditPackage,
  CreditTransaction,
  EditableArticle,
  PaymentTransaction,
  ReferralDashboardData,
  RefundRequestRecord,
  UnlockedArticleRecord,
  UserProfile,
  ProfileLinks,
  StoryFormat,
  SubmissionDeclaration,
  WalletSummary,
  WithdrawalRecord,
  EditableStory,
  EditorMember,
} from '../types/mms.ts';

/**
 * Browser client for the MMS PLUS API. The session lives in an httpOnly cookie,
 * so there is no token to keep here: every request just sends cookies.
 */

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Could not reach MMS PLUS. Check your connection and try again.', {});
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  // 202 (payment still pending) is a normal answer, not an error.
  if (!res.ok) {
    throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `Request failed (${res.status})`, data);
  }
  return data as T;
}

export const get = <T>(path: string) => request<T>('GET', path);
export const post = <T>(path: string, body: unknown = {}) => request<T>('POST', path, body);
export const put = <T>(path: string, body: unknown = {}) => request<T>('PUT', path, body);
export const patch = <T>(path: string, body: unknown = {}) => request<T>('PATCH', path, body);
export const del = <T>(path: string) => request<T>('DELETE', path);

export const qs = (params: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : '';
};

export interface SessionPayload {
  user: UserProfile | null;
  wallet: WalletSummary | null;
}

export interface PublicSettings {
  creditValueNaira: number;
  categoryCredits: Record<ArticleCategory, number>;
  minWithdrawalNaira: number;
  withdrawalDay: string;
  referrerBonusCredits: number;
  referredWelcomeCredits: number;
  earningsHoldDays: number;
  refundRequestWindowDays: number;
  lowBalanceThresholdCredits: number;
  promoCreditExpiryDays: number;
  promotionCpmNaira: number;
  adCpmNaira: number;
  campaignMinBudgetNaira: number;
  adFrequencyCap: number;
  maxVideoMb: number;
  maxDocumentMb: number;
  privateMediaEnabled: boolean;
  /** The private store uses presigned uploads (connected with a store id and OIDC). */
  privateUploadPresigned: boolean;
  paymentsEnabled: boolean;
  /** Paystack public key for the checkout popup; null means checkout opens on Paystack's page. */
  paystackPublicKey: string | null;
  /** Paystack test keys are in use: no real money moves. */
  paymentsTestMode: boolean;
  uploadsEnabled: boolean;
  /** Premium (verified badge and AI Editor) price and the months a member can choose. */
  premiumPlan: PremiumPlan;
  /** An AI provider is set up and switched on, so Premium members can use the AI Editor. */
  aiEditorAvailable: boolean;
}

export interface ResolvedReferralInfo {
  valid: boolean;
  referralCode: string;
  referrerName: string;
  referrerBonusCredits: number;
  referredWelcomeCredits: number;
}

export interface VerifyPaymentResult {
  status: 'verified' | 'pending' | 'failed' | 'abandoned';
  alreadyVerified: boolean;
  message: string;
  referralRewarded?: { referrerName: string; bonusCredits: number };
  wallet: WalletSummary;
  payment: PaymentTransaction;
}

export interface ReaderDashboardData {
  wallet: WalletSummary;
  purchases: CreditTransaction[];
  paymentHistory: PaymentTransaction[];
  unlocks: UnlockedArticleRecord[];
  ledger: CreditLedgerEntry[];
}

export interface ArticleInput {
  title: string;
  subtitle: string;
  category: ArticleCategory;
  readTimeMinutes: number;
  previewContent: string;
  fullContent: string;
  coverImageUrl: string | null;
  action: 'draft' | 'submit';
  contentType: ContentType;
  accessType: AccessType;
  tags: string[];
  sourceReferences: string;
  gallery: GalleryItem[];
  video: VideoInput | null;
  attachmentAssetId: string | null;
  rightsDeclared: boolean;
  summary: string;
  storyFormat: StoryFormat | null;
  isContinuation: boolean;
  chapterNumber: number | null;
  declarations: SubmissionDeclaration[];
}

export interface ProfileInput {
  name?: string;
  penName?: string;
  bio?: string;
  avatarUrl?: string | null;
  headline?: string;
  location?: string;
  phone?: string;
  websiteUrl?: string;
  socialLinks?: ProfileLinks;
  expertise?: string[];
  /** Marks the profile as done after the first-login setup. */
  complete?: boolean;
}

export interface CampaignPaymentResult {
  status: 'verified' | 'pending' | 'failed' | 'abandoned';
  message: string;
  campaignId: string | null;
  accountId: string;
  amountNaira: number;
}

export interface SupportContext {
  payments: Array<{ ref: string; amountNaira: number; status: string; createdAt: string }>;
  unlocks: Array<{ readingTxId: string; title: string; credits: number; status: string; unlockedAt: string }>;
}

export interface AdminMediaRow extends MediaAssetDto {
  ownerName: string;
}

export type CatalogParams = {
  q?: string;
  category?: string;
  author?: string;
  type?: ContentType;
  tag?: string;
  free?: 1;
  following?: 1;
  limit?: number;
  offset?: number;
};

export interface WithdrawalInput {
  amountNaira: number;
  bankCode: string | null;
  bankName: string;
  accountNumber: string;
  accountName: string;
}

/** A Paystack checkout the server has started. */
export interface CheckoutStart {
  reference: string;
  authorizationUrl: string;
  accessCode: string;
}

/** What a business enters to open or update its ad account. */
export interface BusinessInput {
  businessName: string;
  category: string;
  categoryOther: string;
  website: string;
  phone: string;
  businessEmail: string;
  contactName: string;
  registrationNumber: string;
  address: string;
  city: string;
  country: string;
  description: string;
  documents: Array<{ assetId: string; kind: AdDocument['kind'] }>;
  acceptTerms: boolean;
}

export interface AudienceEstimate {
  readers: number;
  totalReaders: number;
  lowEstimate: number;
  highEstimate: number;
  mobileShare: number;
}

export interface PremiumCheckoutStart extends CheckoutStart {
  amount: number;
  currency: 'NGN' | 'USD';
}

export interface PremiumPaymentResult {
  status: 'verified' | 'pending' | 'failed';
  message: string;
  until: string | null;
}

/** The story fields the AI Editor reads. */
export interface AiStoryInput {
  articleId?: string | null;
  title: string;
  subtitle: string;
  summary: string;
  previewContent: string;
  fullContent: string;
  category: ArticleCategory;
  contentType: ContentType;
  sourceReferences: string;
  tags: string[];
}

export interface EmailPreferencesChange {
  set?: Record<string, boolean>;
  pauseAll?: boolean;
  /** Switch off the category the email link came from. */
  unsubscribe?: boolean;
}

export const api = {
  // Session
  me: () => get<SessionPayload>('/auth/me'),
  login: (email: string, password: string) => post<SessionPayload>('/auth/login', { email, password }),
  register: (input: { name: string; email: string; password: string; role: string; referralCode?: string; acceptTerms: boolean; productNews?: boolean }) =>
    post<SessionPayload>('/auth/register', input),
  logout: () => post<{ ok: true }>('/auth/logout'),
  logoutAll: () => post<{ ok: true }>('/auth/logout-all'),
  verifyEmail: (token: string) => post<{ ok: true }>('/auth/verify-email', { token }),
  resendVerification: () => post<{ ok: true; alreadyVerified?: boolean }>('/auth/resend-verification'),
  forgotPassword: (email: string) => post<{ ok: true; message: string }>('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => post<{ ok: true; message: string }>('/auth/reset-password', { token, password }),
  changePassword: (currentPassword: string, newPassword: string) =>
    post<SessionPayload>('/auth/change-password', { currentPassword, newPassword }),
  updateProfile: (input: ProfileInput) => patch<{ user: UserProfile }>('/auth/profile', input),
  /** Turns a reader account into a creator or publisher account. */
  startCreating: (role: 'creator' | 'publisher') => post<SessionPayload>('/auth/start-creating', { role }),

  // Public
  publicSettings: () => get<PublicSettings>('/settings/public'),
  packages: () => get<{ packages: CreditPackage[] }>('/packages'),
  resolveReferral: (code: string) => get<ResolvedReferralInfo>(`/referrals/resolve/${encodeURIComponent(code)}`),

  // Reading
  articles: (params: CatalogParams = {}) =>
    get<{ articles: ArticleSummary[]; total: number; limit: number; offset: number }>(`/articles${qs(params)}`),
  article: (idOrSlug: string) => get<{ article: ArticleDetail }>(`/articles/${encodeURIComponent(idOrSlug)}`),
  unlock: (idOrSlug: string) =>
    post<{ alreadyUnlocked: boolean; creditsCharged: number; wallet: WalletSummary; article: ArticleDetail }>(
      `/articles/${encodeURIComponent(idOrSlug)}/unlock`
    ),
  requestRefund: (idOrSlug: string, reason: string) =>
    post<{ ok: true; message: string }>(`/articles/${encodeURIComponent(idOrSlug)}/refund-request`, { reason }),
  bookmarks: () => get<{ articles: ArticleSummary[] }>('/bookmarks'),
  addBookmark: (articleId: string) => put<{ bookmarked: true }>(`/bookmarks/${articleId}`),
  removeBookmark: (articleId: string) => del<{ bookmarked: false }>(`/bookmarks/${articleId}`),
  comments: (articleId: string) => get<{ comments: ArticleComment[] }>(`/articles/${articleId}/comments`),
  addComment: (articleId: string, body: string) => post<{ comment: ArticleComment }>(`/articles/${articleId}/comments`, { body }),
  deleteComment: (id: string) => del<{ ok: true }>(`/comments/${id}`),
  author: (id: string) => get<{ author: AuthorProfile; articles: ArticleSummary[] }>(`/authors/${encodeURIComponent(id)}`),

  // Wallet and payments
  readerDashboard: () => get<ReaderDashboardData>('/reader/dashboard'),
  /** Sending credits to a friend: check the name first, then send. */
  checkTransfer: (input: { email: string; credits: number }) => post<CreditTransferCheck>('/wallet/transfers/check', input),
  sendCredits: (input: { email: string; credits: number; note: string; idempotencyKey: string }) => post<CreditTransferResult>('/wallet/transfers', input),
  initiatePayment: (packageId: string, paymentMethod: string) =>
    post<{ payment: PaymentTransaction; authorizationUrl: string; accessCode: string; reference: string }>('/payments/initiate', { packageId, paymentMethod }),
  verifyPayment: (reference: string) => post<VerifyPaymentResult>('/payments/verify', { reference }),
  referrals: () => get<ReferralDashboardData>('/referrals/me'),

  // Creator studio
  creatorDashboard: () => get<CreatorDashboardData>('/creator/dashboard'),
  creatorArticle: (id: string) => get<{ article: EditableArticle }>(`/creator/articles/${id}`),
  createArticle: (input: ArticleInput) => post<{ articleId: string; slug: string; status: ArticleStatus }>('/creator/articles', input),
  updateArticle: (id: string, input: ArticleInput) =>
    put<{ articleId: string; slug: string; status: ArticleStatus }>(`/creator/articles/${id}`, input),
  archiveArticle: (id: string) => post<{ status: ArticleStatus }>(`/creator/articles/${id}/archive`),
  restoreArticle: (id: string) => post<{ status: ArticleStatus }>(`/creator/articles/${id}/restore`),
  deleteArticle: (id: string) => del<{ ok: true }>(`/creator/articles/${id}`),
  banks: () => get<{ banks: Bank[]; verificationAvailable: boolean }>('/creator/banks'),
  resolveAccount: (accountNumber: string, bankCode: string) =>
    post<{ accountName: string; accountNumber: string }>('/creator/resolve-account', { accountNumber, bankCode }),
  requestWithdrawal: (input: WithdrawalInput) =>
    post<{ withdrawalRef: string; status: string; message: string; accountName: string }>('/creator/withdrawals', input),

  // Engagement
  track: (input: { kind: 'open' | 'qualified_read' | 'video_start' | 'video_qualified' | 'share' | 'profile_visit'; articleId?: string; creatorId?: string; watchSeconds?: number }) =>
    post<{ counted: boolean }>('/events', input).catch(() => ({ counted: false })),
  history: () => get<{ items: ReadingHistoryItem[] }>('/me/history'),
  clearHistory: () => del<{ ok: true }>('/me/history'),
  follow: (creatorId: string) => put<{ following: true }>(`/follows/${creatorId}`),
  unfollow: (creatorId: string) => del<{ following: false }>(`/follows/${creatorId}`),
  following: () => get<{ creators: FollowedCreator[] }>('/me/following'),
  rate: (articleId: string, rating: number) =>
    put<{ rating: { average: number | null; count: number; mine: number | null } }>(`/articles/${articleId}/rating`, { rating }),
  report: (input: { targetType: 'article' | 'comment' | 'campaign'; targetId: string; reason: ReportReason; details: string; evidenceUrl?: string; claimantName?: string; claimantEmail?: string }) =>
    post<{ ok: true; message: string }>('/reports', input),
  notifications: () => get<{ items: NotificationItem[]; unread: number }>('/notifications'),
  unreadCount: () => get<{ unread: number }>('/notifications/unread-count'),
  markRead: (ids?: string[]) => post<{ ok: true }>('/notifications/read', ids ? { ids } : {}),
  updatePrefs: (prefs: Partial<NotificationPrefs>) => patch<{ prefs: NotificationPrefs }>('/me/notification-prefs', prefs),

  // Email preferences: from a signed link in an email, or for the signed-in reader
  emailPreferences: (token: string) => get<{ view: EmailPreferencesView }>(`/email/preferences?t=${encodeURIComponent(token)}`),
  saveEmailPreferences: (token: string, change: EmailPreferencesChange) => post<{ view: EmailPreferencesView }>('/email/preferences', { token, ...change }),
  myEmailPreferences: () => get<{ view: EmailPreferencesView }>('/me/email-preferences'),
  saveMyEmailPreferences: (change: EmailPreferencesChange) => post<{ view: EmailPreferencesView }>('/me/email-preferences', change),

  // Support, appeals and privacy
  tickets: () => get<{ tickets: SupportTicket[] }>('/support/tickets'),
  ticket: (id: string) => get<{ ticket: SupportTicketDetail }>(`/support/tickets/${id}`),
  openTicket: (input: { category: TicketCategory; subject: string; reference?: string; message: string }) =>
    post<{ ticketId: string; ref: string }>('/support/tickets', input),
  replyTicket: (id: string, body: string) => post<{ ticket: SupportTicketDetail }>(`/support/tickets/${id}/messages`, { body }),
  appeals: () => get<{ appeals: AppealRecord[] }>('/appeals'),
  appeal: (input: { targetType: 'article' | 'campaign' | 'ad_account'; targetId: string; message: string }) => post<{ ok: true; message: string }>('/appeals', input),
  privacy: () => get<PrivacyStatus>('/me/privacy'),
  exportUrl: '/api/me/export',
  requestDeletion: (reason: string) => post<{ ok: true; message: string }>('/me/deletion-request', { reason }),
  cancelDeletion: () => del<{ ok: true }>('/me/deletion-request'),

  // Media library
  registerMedia: (input: { url: string; pathname: string; contentType: string; sizeBytes: number; name: string; access: 'public' | 'private'; durationSeconds?: number | null }) =>
    post<{ asset: MediaAssetDto }>('/media', input),
  myMedia: () => get<{ assets: MediaAssetDto[] }>('/creator/media'),
  deleteMedia: (id: string) => del<{ ok: true }>(`/creator/media/${id}`),

  // Premium: the verified badge and the AI Editor
  premium: {
    view: () => get<PremiumView>('/premium'),
    checkout: (months: number, currency: 'NGN' | 'USD') => post<PremiumCheckoutStart>('/premium/checkout', { months, currency }),
    verify: (reference: string) => post<PremiumPaymentResult>('/premium/verify', { reference }),
  },
  receipt: (ref: string) => get<{ receipt: Receipt }>(`/receipts/${encodeURIComponent(ref)}`),
  aiReview: (story: AiStoryInput) => post<{ review: AiEditorReview }>('/creator/ai/review', story),
  aiAssist: (action: AiAssistAction, story: AiStoryInput, passage = '') => post<{ assist: AiAssistResult }>('/creator/ai/assist', { ...story, action, passage }),
  aiCoverImage: (story: { articleId?: string | null; title: string; subtitle: string; category: string; brief: string }) =>
    post<{ image: AiCoverImage }>('/creator/ai/cover-image', story),

  // Promotion and advertising
  ads: {
    accounts: () => get<{ accounts: AdAccount[] }>('/ads/accounts'),
    /** AI drafts of the ad: three headline, text and button options. */
    aiCopy: (input: AdCopyRequest) => post<{ copy: AdCopyResult }>('/ads/ai/copy', input),
    /** AI drafts of the "About the business" text. */
    aiDescribe: (input: BusinessBlurbRequest) => post<{ blurb: BusinessBlurbResult }>('/ads/ai/describe', input),
    categories: () => get<{ categories: AdBusinessCategory[] }>('/ads/categories'),
    createAccount: (input: BusinessInput) => post<{ account: AdAccount }>('/ads/accounts', input),
    updateAccount: (id: string, input: BusinessInput) => patch<{ account: AdAccount }>(`/ads/accounts/${id}`, input),
    history: (id: string) => get<{ events: AdAccountEvent[] }>(`/ads/accounts/${id}/history`),
    documentUrl: (id: string, assetId: string) => `/api/ads/accounts/${id}/documents/${assetId}`,
    overview: (id: string) => get<AdOverview>(`/ads/accounts/${id}/overview`),
    setLowBalanceAlert: (id: string, lowBalanceNaira: number) => patch<{ ok: true; lowBalanceNaira: number }>(`/ads/accounts/${id}/alerts`, { lowBalanceNaira }),
    requestRefund: (id: string, input: { amountNaira: number; reason: string; bankDetails: string }) =>
      post<{ request: AdRefundRequest }>(`/ads/accounts/${id}/refund-requests`, input),
    cancelRefund: (requestId: string) => del<{ ok: true }>(`/ads/refund-requests/${requestId}`),
    audience: (params: { categories?: string; sectors?: string; devices?: string }) => get<AudienceEstimate>(`/ads/audience${qs(params)}`),
    team: (id: string) => get<{ account: AdAccount }>(`/ads/accounts/${id}/team`),
    addMember: (id: string, email: string, role: 'manager' | 'viewer') => post<{ ok: true }>(`/ads/accounts/${id}/members`, { email, role }),
    removeMember: (id: string, userId: string) => del<{ ok: true }>(`/ads/accounts/${id}/members/${userId}`),
    billing: (id: string) => get<AdBilling>(`/ads/accounts/${id}/billing`),
    topUp: (id: string, amountNaira: number) => post<CheckoutStart>(`/ads/accounts/${id}/topup`, { amountNaira }),
    verifyPayment: (reference: string) => post<CampaignPaymentResult>('/ads/payments/verify', { reference }),
    campaigns: (params: { kind?: CampaignKind; account?: string } = {}) => get<{ campaigns: Campaign[] }>(`/ads/campaigns${qs(params)}`),
    campaign: (id: string) => get<{ campaign: Campaign; report: CampaignReport }>(`/ads/campaigns/${id}`),
    create: (input: Partial<CampaignInput> & Pick<CampaignInput, 'kind' | 'name' | 'objective' | 'format' | 'placements' | 'budgetNaira'>) =>
      post<{ campaign: Campaign }>('/ads/campaigns', input),
    update: (id: string, input: Partial<CampaignInput> & Pick<CampaignInput, 'kind' | 'name' | 'objective' | 'format' | 'placements' | 'budgetNaira'>) =>
      put<{ campaign: Campaign }>(`/ads/campaigns/${id}`, input),
    submit: (id: string) => post<{ campaign: Campaign }>(`/ads/campaigns/${id}/submit`),
    checkout: (id: string) => post<CheckoutStart>(`/ads/campaigns/${id}/checkout`),
    pause: (id: string) => post<{ status: string }>(`/ads/campaigns/${id}/pause`),
    resume: (id: string) => post<{ status: string }>(`/ads/campaigns/${id}/resume`),
    end: (id: string) => post<{ status: string }>(`/ads/campaigns/${id}/end`),
    duplicate: (id: string) => post<{ campaignId: string }>(`/ads/campaigns/${id}/duplicate`),
    serve: (params: { placement: Placement; kind?: CampaignKind; category?: string; articleId?: string; tag?: string }) =>
      get<{ slot: AdSlot | null }>(`/ads/serve${qs(params)}`).catch(() => ({ slot: null })),
    impression: (token: string, automated = false) =>
      post<{ valid: boolean }>('/ads/impression', automated ? { token, automated } : { token }).catch(() => ({ valid: false })),
  },

  // Admin
  admin: {
    /** Asks Paystack about a credit purchase now; credits the buyer if it was paid. */
    checkPayment: (ref: string) =>
      post<{ status: PaymentStatus; credited: boolean; message: string }>(`/admin/payments/${encodeURIComponent(ref)}/check`),
    contentReports: (status = 'open') => get<{ reports: ContentReportRow[] }>(`/admin/content-reports${qs({ status })}`),
    resolveReport: (id: string, action: 'dismiss' | 'takedown' | 'hide_comment' | 'stop_campaign', note: string) =>
      post<{ ok: true; status: string }>(`/admin/content-reports/${id}/resolve`, { action, note }),
    takeDown: (id: string, reason: string) => post<{ ok: true }>(`/admin/articles/${id}/takedown`, { reason }),
    reinstate: (id: string) => post<{ ok: true }>(`/admin/articles/${id}/reinstate`),
    appeals: (status = 'open') => get<{ appeals: AppealRecord[] }>(`/admin/appeals${qs({ status })}`),
    resolveAppeal: (id: string, decision: 'upheld' | 'overturned', note: string) => post<{ ok: true }>(`/admin/appeals/${id}/resolve`, { decision, note }),
    support: (status = 'open') => get<{ tickets: SupportTicket[] }>(`/admin/support${qs({ status })}`),
    supportTicket: (id: string) => get<{ ticket: SupportTicketDetail; context: SupportContext }>(`/admin/support/${id}`),
    replySupport: (id: string, body: string, status: 'open' | 'awaiting_reader' | 'resolved') => post<{ ok: true }>(`/admin/support/${id}/reply`, { body, status }),
    privacyRequests: (status = 'open') => get<{ requests: PrivacyRequestRow[] }>(`/admin/privacy-requests${qs({ status })}`),
    completePrivacy: (id: string, note: string) => post<{ ok: true }>(`/admin/privacy-requests/${id}/complete`, { note }),
    rejectPrivacy: (id: string, note: string) => post<{ ok: true }>(`/admin/privacy-requests/${id}/reject`, { note }),
    setStaffRoles: (userId: string, roles: StaffRole[]) => put<{ ok: true; roles: StaffRole[] }>(`/admin/users/${userId}/staff-roles`, { roles }),
    editors: () => get<{ editors: EditorMember[] }>('/admin/editors'),
    addEditor: (body: { email: string; name: string; headline: string; bio: string; phone: string; location: string; avatarUrl: string }) =>
      post<{ editor: EditorMember; message: string }>('/admin/editors', body),
    resendEditorInvite: (id: string) => post<{ ok: true; message: string }>(`/admin/editors/${id}/resend`),
    removeEditor: (id: string) => del<{ ok: true }>(`/admin/editors/${id}`),
    storyContent: (id: string) => get<{ story: EditableStory }>(`/admin/articles/${id}/content`),
    editStory: (id: string, story: EditableStory & { note?: string }) => patch<{ ok: true; changed: string[] }>(`/admin/articles/${id}/content`, story),
    setPricing: (articleId: string, priceCredits: number | null, accessType?: AccessType) =>
      patch<{ ok: true }>(`/admin/pricing/articles/${articleId}`, { priceCredits, accessType }),
    campaigns: (kind?: CampaignKind, status?: string) => get<{ campaigns: Campaign[] }>(`/admin/campaigns${qs({ kind, status })}`),
    approveCampaign: (id: string) => post<{ ok: true; status: string }>(`/admin/campaigns/${id}/approve`),
    rejectCampaign: (id: string, note: string) => post<{ ok: true }>(`/admin/campaigns/${id}/reject`, { note }),
    advertisers: (status = 'pending', q = '') =>
      get<{ accounts: AdAccount[]; counts: Record<string, number> }>(`/admin/advertisers${qs({ status, q: q || undefined })}`),
    advertiser: (id: string) =>
      get<{ account: AdAccount; history: AdAccountEvent[]; risks: AdRiskSignal[]; campaigns: Campaign[] }>(`/admin/advertisers/${id}`),
    advertiserDocumentUrl: (id: string, assetId: string) => `/api/admin/advertisers/${id}/documents/${assetId}`,
    decideAdvertiser: (id: string, decision: 'verify' | 'reject' | 'suspend' | 'reinstate', note: string, reasons: string[] = []) =>
      post<{ ok: true; status: string }>(`/admin/advertisers/${id}/${decision}`, { note, reasons }),
    adCategories: () => get<{ categories: AdBusinessCategory[]; otherAnswers: Array<{ label: string; count: number }> }>('/admin/ad-categories'),
    addAdCategory: (label: string) => post<{ ok: true; id: string }>('/admin/ad-categories', { label }),
    updateAdCategory: (id: string, input: { label?: string; active?: boolean; sortOrder?: number }) => patch<{ ok: true }>(`/admin/ad-categories/${id}`, input),
    deleteAdCategory: (id: string) => del<{ ok: true }>(`/admin/ad-categories/${id}`),
    adTransactions: (params: { status?: string; q?: string; days?: number } = {}) =>
      get<{ transactions: AdTransactionRow[]; totals: { paidNaira: number; paidCount: number; pending: number; failed: number } }>(
        `/admin/ad-transactions${qs({ status: params.status, q: params.q || undefined, days: params.days })}`
      ),
    adAnalytics: (days = 30) => get<AdminAdAnalytics>(`/admin/ad-analytics${qs({ days })}`),
    adRefundRequests: (status = 'open') => get<{ requests: AdRefundRequest[] }>(`/admin/ad-refund-requests${qs({ status })}`),
    payAdRefund: (id: string, payoutReference: string, note = '', amountNaira?: number) =>
      post<{ ok: true; balanceNaira: number }>(`/admin/ad-refund-requests/${id}/pay`, { payoutReference, note, amountNaira }),
    rejectAdRefund: (id: string, note: string) => post<{ ok: true }>(`/admin/ad-refund-requests/${id}/reject`, { note }),
    ai: () => get<AiAdminData>('/admin/ai'),
    addAiProvider: (preset: string) => post<{ provider: AiProviderDto }>('/admin/ai/providers', { preset }),
    updateAiProvider: (id: string, input: { label?: string; model?: string; baseUrl?: string; apiKey?: string; clearKey?: boolean }) =>
      patch<{ provider: AiProviderDto }>(`/admin/ai/providers/${id}`, input),
    activateAiProvider: (id: string) => post<{ ok: true }>(`/admin/ai/providers/${id}/activate`),
    testAiProvider: (id: string) => post<{ ok: boolean; message: string }>(`/admin/ai/providers/${id}/test`),
    aiModels: (id: string) => get<{ models: string[] }>(`/admin/ai/providers/${id}/models`),
    deleteAiProvider: (id: string) => del<{ ok: true }>(`/admin/ai/providers/${id}`),
    savePremiumSettings: (input: PremiumPlan & { aiDailyLimit: number }) => put<{ ok: true }>('/admin/ai/settings', input),
    runAiAssessment: (articleId: string) => post<{ assessment: AiAssessment }>(`/admin/articles/${articleId}/ai-assessment`),
    premium: () => get<AdminPremiumData>('/admin/premium'),
    /** Verifies someone, or adds months to their verification (complimentary Premium). */
    grantPremium: (who: { userId: string } | { email: string }, months: number, note: string) =>
      post<{ ok: true; until: string; extended: boolean }>('/admin/premium/grant', { ...who, months, note }),
    searchUsers: (q: string) => get<{ users: AdminUserRow[] }>(`/admin/users?q=${encodeURIComponent(q)}`),
    revokePremium: (userId: string, note: string) => post<{ ok: true }>('/admin/premium/revoke', { userId, note }),
    checkPremiumPayment: (ref: string) =>
      post<PremiumPaymentResult & { paystackStatus: string | null; paystackMessage: string | null }>(`/admin/premium/payments/${encodeURIComponent(ref)}/check`),
    adjustAdAccount: (id: string, amountNaira: number, reason: string) => post<{ ok: true; balanceNaira: number }>(`/admin/ad-accounts/${id}/adjust`, { amountNaira, reason }),
    refundAdAccount: (id: string, amountNaira: number, reference: string, reason: string) =>
      post<{ ok: true; balanceNaira: number }>(`/admin/ad-accounts/${id}/refund`, { amountNaira, reference, reason }),
    campaignLedger: () =>
      get<{ totals: Array<{ kind: string; revenueNaira: number; depositsNaira: number; unusedBalanceNaira: number; refundsNaira: number }> }>('/admin/campaign-ledger'),
    media: () => get<{ assets: AdminMediaRow[]; privateStore: boolean }>('/admin/media'),
    removeMedia: (id: string, reason: string) => post<{ ok: true }>(`/admin/media/${id}/remove`, { reason }),

    overview: () => get<AdminOverviewData>('/admin/overview'),
    updateSettings: (input: Partial<AdminSettings>) => put<{ settings: AdminSettings }>('/admin/settings', input),
    createPackage: (input: { name: string; priceNaira: number; credits: number; bonusCredits: number; description: string }) =>
      post<{ id: string }>('/admin/packages', input),
    updatePackage: (
      id: string,
      input: Partial<{ name: string; priceNaira: number; credits: number; bonusCredits: number; description: string; isActive: boolean }>
    ) => put<{ ok: true }>(`/admin/packages/${id}`, input),
    grantCredits: (userId: string, credits: number, reason: string) =>
      post<{ ok: true; reference: string }>('/admin/bonus-credits', { userId, credits, reason }),
    refundUnlock: (readingTxId: string, reason: string) =>
      post<{ ok: true; restoredCredits: number }>('/admin/refunds', { readingTxId, reason }),
    setUserStatus: (userId: string, status: 'active' | 'suspended') => patch<{ ok: true }>(`/admin/users/${userId}/status`, { status }),
    setUserRole: (userId: string, role: 'reader' | 'creator' | 'publisher') => patch<{ ok: true }>(`/admin/users/${userId}/role`, { role }),
    setFraudAlert: (id: string, status: 'open' | 'resolved') => patch<{ ok: true }>(`/admin/fraud-alerts/${id}`, { status }),
    articles: (status: string) => get<{ articles: AdminArticleRow[] }>(`/admin/articles${qs({ status, limit: 100 })}`),
    /** Publishes straight away unless publish is false, which leaves it Approved for later. */
    approveArticle: (id: string, publish = true) => post<{ ok: true; status: string }>(`/admin/articles/${id}/approve`, { publish }),
    startReview: (id: string) => post<{ ok: true }>(`/admin/articles/${id}/start-review`),
    articleCounts: () => get<{ counts: Record<string, number> }>('/admin/articles/counts'),
    /** Revision required: back to the writer with a note. */
    rejectArticle: (id: string, note: string) => post<{ ok: true }>(`/admin/articles/${id}/reject`, { note }),
    /** Rejected: final, though the writer can appeal. */
    declineArticle: (id: string, note: string) => post<{ ok: true }>(`/admin/articles/${id}/decline`, { note }),
    archiveArticle: (id: string, reason: string) => post<{ ok: true }>(`/admin/articles/${id}/archive`, { reason }),
    restoreArticle: (id: string) => post<{ ok: true }>(`/admin/articles/${id}/restore`),
    featureArticle: (id: string, isFeatured: boolean, featuredRank = 10) =>
      patch<{ ok: true }>(`/admin/articles/${id}/feature`, { isFeatured, featuredRank }),
    withdrawals: (status: string) =>
      get<{ withdrawals: WithdrawalRecord[]; paystackEnabled: boolean }>(`/admin/withdrawals${qs({ status, limit: 100 })}`),
    payWithdrawal: (id: string) => post<{ withdrawal: WithdrawalRecord }>(`/admin/withdrawals/${id}/pay`),
    markWithdrawalPaid: (id: string, note: string) => post<{ ok: true }>(`/admin/withdrawals/${id}/mark-paid`, { note }),
    rejectWithdrawal: (id: string, reason: string) => post<{ ok: true }>(`/admin/withdrawals/${id}/reject`, { reason }),
    refundRequests: (status: string) => get<{ requests: RefundRequestRecord[] }>(`/admin/refund-requests${qs({ status, limit: 100 })}`),
    approveRefund: (id: string, note: string) => post<{ ok: true; restoredCredits: number }>(`/admin/refund-requests/${id}/approve`, { note }),
    rejectRefund: (id: string, note: string) => post<{ ok: true }>(`/admin/refund-requests/${id}/reject`, { note }),
    comments: (status: string) => get<{ comments: AdminCommentRow[] }>(`/admin/comments${qs({ status, limit: 100 })}`),
    setCommentStatus: (id: string, status: 'visible' | 'hidden') => patch<{ ok: true }>(`/admin/comments/${id}`, { status }),
    auditLog: (offset = 0) => get<{ entries: AuditLogEntry[] }>(`/admin/audit-log${qs({ limit: 50, offset })}`),
    report: (from?: string, to?: string) => get<AdminReport>(`/admin/reports${qs({ from, to })}`),
    exportUrl: (type: string, from?: string, to?: string) => `/api/admin/exports/${type}${qs({ from, to })}`,
    emails: () => get<AdminEmailsData>('/admin/emails'),
    emailPreview: (id: string) => get<{ subject: string; html: string; text: string }>(`/admin/emails/${id}/preview`),
    sendTestEmail: (id: string) => post<{ ok: boolean; status: string; message: string }>(`/admin/emails/${id}/test`),
  },
};
