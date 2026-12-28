const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== 'undefined' ? '/api' : 'http://127.0.0.1:5000/api');

class ApiClient {
  private getToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('token');
  }

  async request<T = any>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<{ success: boolean; data?: T; message?: string; meta?: any; pagination?: any }> {
    const url = `${API_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const token = this.getToken();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers,
        credentials: 'include',
      });

      const json = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(json.message || `Request failed with status ${response.status}`);
      }

      return json;
    } catch (error: any) {
      const isConnectionError =
        error.message === 'Failed to fetch' ||
        error.name === 'TypeError' ||
        error.message?.includes('NetworkError');

      return {
        success: false,
        message: isConnectionError
          ? 'Cannot connect to server. Please ensure the backend server is running on port 5000 (npm run dev:backend).'
          : error.message || 'Network error or backend unavailable',
      };
    }
  }

  // Auth methods
  async register(data: any) {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async login(data: any) {
    return this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async firebaseAuth(data: {
    idToken: string;
    role?: 'student' | 'employer';
    companyName?: string;
    designation?: string;
  }) {
    return this.request('/auth/firebase', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async verifyLoginOtp(challengeId: string, otp: string) {
    return this.request('/auth/login/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeId, otp }),
    });
  }

  async resendLoginOtp(challengeId: string) {
    return this.request('/auth/login/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeId }),
    });
  }

  async getLoginHistory() {
    return this.request('/auth/login-history');
  }

  async getActiveSessions() {
    return this.request('/auth/sessions');
  }

  async revokeSession(sessionId: string) {
    return this.request(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  }

  async revokeOtherSessions() {
    return this.request('/auth/sessions/revoke-others', {
      method: 'POST',
    });
  }

  async googleAuth(data: {
    idToken: string;
    role?: 'student' | 'employer';
    companyName?: string;
    designation?: string;
  }) {
    return this.request('/auth/google', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async logout() {
    return this.request('/auth/logout', { method: 'POST' });
  }

  async getMe() {
    return this.request('/auth/me');
  }

  // Task 2: Forgot Password & Account Recovery
  async requestRecoveryOtp(method: 'email' | 'mobile', identifier: string) {
    return this.request('/auth/forgot-password/request-otp', {
      method: 'POST',
      body: JSON.stringify({ method, identifier }),
    });
  }

  async verifyRecoveryOtp(challengeId: string, otp: string) {
    return this.request('/auth/forgot-password/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeId, otp }),
    });
  }

  async resendRecoveryOtp(challengeId: string) {
    return this.request('/auth/forgot-password/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeId }),
    });
  }

  async completePasswordReset(resetToken: string) {
    return this.request('/auth/forgot-password/complete-reset', {
      method: 'POST',
      body: JSON.stringify({ resetToken }),
    });
  }

  async changePassword(data: { currentPassword: string; newPassword: string; confirmPassword: string }) {
    return this.request('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Task 3: Subscriptions & Payments
  async getSubscriptionPlans() {
    return this.request('/subscriptions/plans');
  }

  async getCurrentSubscription() {
    return this.request('/subscriptions/current');
  }

  async getSubscriptionQuota() {
    return this.request('/subscriptions/quota');
  }

  async getSubscriptionHistory() {
    return this.request('/subscriptions/history');
  }

  async getPaymentHistory() {
    return this.request('/subscriptions/payments');
  }

  async getInvoices() {
    return this.request('/subscriptions/invoices');
  }

  async initiateSubscriptionCheckout(plan: string, actionType: 'PURCHASE' | 'UPGRADE' | 'RENEW' = 'PURCHASE') {
    return this.request('/subscriptions/checkout', {
      method: 'POST',
      body: JSON.stringify({ plan, actionType }),
    });
  }

  async verifySubscriptionPayment(data: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) {
    return this.request('/subscriptions/verify-payment', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async scheduleSubscriptionDowngrade(plan: string) {
    return this.request('/subscriptions/downgrade', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
  }

  async cancelSubscription() {
    return this.request('/subscriptions/cancel', {
      method: 'POST',
    });
  }

  // Task 4: Premium Resume Builder
  async getResumeEligibility() {
    return this.request('/resume-builder/eligibility');
  }

  async getResumeDraft() {
    return this.request('/resume-builder/draft');
  }

  async saveResumeDraft(data: any) {
    return this.request('/resume-builder/draft', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async requestResumeOtp() {
    return this.request('/resume-builder/request-otp', {
      method: 'POST',
    });
  }

  async verifyResumeOtp(requestId: string, otp: string) {
    return this.request('/resume-builder/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ requestId, otp }),
    });
  }

  async createResumeOrder(requestId: string) {
    return this.request('/resume-builder/create-order', {
      method: 'POST',
      body: JSON.stringify({ requestId }),
    });
  }

  async verifyResumePayment(data: {
    requestId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    versionName?: string;
  }) {
    return this.request('/resume-builder/verify-payment', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getResumeHistory() {
    return this.request('/resume-builder/history');
  }

  async setDefaultResumeVersion(versionId: string) {
    return this.request(`/resume-builder/versions/${versionId}/default`, {
      method: 'PATCH',
    });
  }

  async deleteResumeVersion(versionId: string) {
    return this.request(`/resume-builder/versions/${versionId}`, {
      method: 'DELETE',
    });
  }

  // Task 5: Multilingual & French OTP
  async getSupportedLanguages() {
    return this.request('/language/supported');
  }

  async getLanguagePreference() {
    return this.request('/language/preference');
  }

  async requestLanguageChange(language: string) {
    return this.request('/language/change', {
      method: 'POST',
      body: JSON.stringify({ language }),
    });
  }

  async verifyFrenchOtp(requestId: string, otp: string) {
    return this.request('/language/french/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ requestId, otp }),
    });
  }

  async getLanguageHistory() {
    return this.request('/language/history');
  }

  // Internships
  async getInternships(params: Record<string, any> = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    return this.request(`/internships?${query.toString()}`);
  }

  async getFeaturedInternships() {
    return this.request('/internships/featured');
  }

  async getCategories() {
    return this.request('/internships/categories');
  }

  async getInternshipById(id: string) {
    return this.request(`/internships/${id}`);
  }

  async createInternship(data: any) {
    return this.request('/internships', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateInternship(id: string, data: any) {
    return this.request(`/internships/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteInternship(id: string) {
    return this.request(`/internships/${id}`, { method: 'DELETE' });
  }

  // Jobs
  async getJobs(params: Record<string, any> = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    return this.request(`/jobs?${query.toString()}`);
  }

  async getJobById(id: string) {
    return this.request(`/jobs/${id}`);
  }

  async createJob(data: any) {
    return this.request('/jobs', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Applications
  async apply(data: any) {
    return this.request('/applications', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getMyApplications() {
    return this.request('/applications/me');
  }

  async withdrawApplication(id: string) {
    return this.request(`/applications/${id}/withdraw`, { method: 'POST' });
  }

  async getEmployerApplications(params: Record<string, any> = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    return this.request(`/applications/employer?${query.toString()}`);
  }

  async updateApplicationStatus(id: string, status: string, note?: string) {
    return this.request(`/applications/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    });
  }

  // Companies
  async getCompanies(params: Record<string, any> = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    return this.request(`/companies?${query.toString()}`);
  }

  async getCompanyByIdentifier(identifier: string) {
    return this.request(`/companies/${identifier}`);
  }

  // Student Profile
  async getStudentProfile() {
    return this.request('/students/me');
  }

  async updateStudentProfile(data: any) {
    return this.request('/students/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // Bookmarks / Saved Opportunities
  async getSavedOpportunities() {
    return this.request('/saved-opportunities');
  }

  async saveOpportunity(id: string, type: 'internship' | 'job' = 'internship') {
    return this.request(`/saved-opportunities/${id}`, {
      method: 'POST',
      body: JSON.stringify({ opportunityType: type }),
    });
  }

  async unsaveOpportunity(id: string) {
    return this.request(`/saved-opportunities/${id}`, {
      method: 'DELETE',
    });
  }

  // Reports
  async reportListing(data: any) {
    return this.request('/reports', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Admin
  async getAdminStats() {
    return this.request('/admin/stats');
  }

  async getAdminReports(params: Record<string, any> = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    return this.request(`/admin/reports?${query.toString()}`);
  }

  async resolveReport(id: string, data: any) {
    return this.request(`/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async getAdminUsers(params: Record<string, any> = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    return this.request(`/admin/users?${query.toString()}`);
  }

  async verifyCompany(companyId: string, verified: boolean) {
    return this.request('/admin/verify-company', {
      method: 'PATCH',
      body: JSON.stringify({ companyId, verified }),
    });
  }

  // ==========================================
  // Public Space (Community Engagement) APIs
  // ==========================================
  async getPostingAllowance() {
    return this.request('/public-space/allowance');
  }

  async getCommunityFeed(params: Record<string, any> = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    return this.request(`/public-space/feed?${query.toString()}`);
  }

  async getPostById(id: string) {
    return this.request(`/public-space/posts/${id}`);
  }

  async createPost(data: { content: string; mediaUrls?: string[]; mediaType?: string; privacy?: string }) {
    return this.request('/public-space/posts', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updatePost(id: string, data: { content?: string; privacy?: string }) {
    return this.request(`/public-space/posts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deletePost(id: string) {
    return this.request(`/public-space/posts/${id}`, {
      method: 'DELETE',
    });
  }

  async likePost(id: string) {
    return this.request(`/public-space/posts/${id}/like`, {
      method: 'POST',
    });
  }

  async unlikePost(id: string) {
    return this.request(`/public-space/posts/${id}/like`, {
      method: 'DELETE',
    });
  }

  async getPostComments(postId: string) {
    return this.request(`/public-space/posts/${postId}/comments`);
  }

  async addPostComment(postId: string, content: string) {
    return this.request(`/public-space/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  }

  async deletePostComment(postId: string, commentId: string) {
    return this.request(`/public-space/posts/${postId}/comments/${commentId}`, {
      method: 'DELETE',
    });
  }

  async sharePost(postId: string, commentary?: string) {
    return this.request(`/public-space/posts/${postId}/share`, {
      method: 'POST',
      body: JSON.stringify({ commentary, caption: commentary }),
    });
  }

  async savePost(postId: string) {
    return this.request(`/public-space/posts/${postId}/save`, {
      method: 'POST',
    });
  }

  async unsavePost(postId: string) {
    return this.request(`/public-space/posts/${postId}/save`, {
      method: 'DELETE',
    });
  }

  async getSavedPosts() {
    return this.request('/public-space/saved-posts');
  }

  async reportPost(postId: string, data: { reason: string; details?: string }) {
    return this.request(`/public-space/posts/${postId}/report`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async trackPostView(postId: string) {
    return this.request(`/public-space/posts/${postId}/view`, {
      method: 'POST',
    });
  }

  // Friend System APIs
  async sendFriendRequest(targetUserId: string) {
    return this.request('/public-space/friends/request', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
  }

  async respondFriendRequest(requestId: string, action: 'accept' | 'reject') {
    return this.request(`/public-space/friends/request/${requestId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  }

  async cancelFriendRequest(targetUserId: string) {
    return this.request(`/public-space/friends/request/${targetUserId}/cancel`, {
      method: 'DELETE',
    });
  }

  async removeFriend(targetUserId: string) {
    return this.request(`/public-space/friends/${targetUserId}`, {
      method: 'DELETE',
    });
  }

  async getFriendsList(userId?: string) {
    const url = userId ? `/public-space/friends?userId=${userId}` : '/public-space/friends';
    return this.request(url);
  }

  async getPendingFriendRequests() {
    return this.request('/public-space/friends/pending');
  }

  // Follow & Community Profiles
  async followUser(targetUserId: string) {
    return this.request(`/public-space/users/${targetUserId}/follow`, {
      method: 'POST',
    });
  }

  async unfollowUser(targetUserId: string) {
    return this.request(`/public-space/users/${targetUserId}/follow`, {
      method: 'DELETE',
    });
  }

  async getCommunityProfile(identifier: string) {
    return this.request(`/public-space/users/${identifier}/profile`);
  }

  // Discovery & Notifications
  async searchCommunityUsers(q: string) {
    return this.request(`/public-space/users/search?q=${encodeURIComponent(q)}`);
  }

  async getTrendingHashtags() {
    return this.request('/public-space/trending-hashtags');
  }

  async getCommunityNotifications() {
    return this.request('/public-space/notifications');
  }

  async markCommunityNotificationRead(notificationId: string) {
    return this.request(`/public-space/notifications/${notificationId}/read`, {
      method: 'PATCH',
    });
  }

  async markAllCommunityNotificationsRead() {
    return this.request('/public-space/notifications/read-all', {
      method: 'PATCH',
    });
  }
}

export const api = new ApiClient();
