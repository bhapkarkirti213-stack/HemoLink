(function () {
  'use strict';

  const sessionKey = 'blood360-user';

  function request(path, options) {
    const settings = Object.assign({ headers: {} }, options || {});
    settings.headers = Object.assign({ 'Content-Type': 'application/json' }, settings.headers);
    settings.credentials = 'same-origin';
    settings.headers = Object.fromEntries(Object.entries(settings.headers).filter(([key]) => key !== 'Content-Type' || settings.body));
    if (settings.body && typeof settings.body === 'object') settings.body = JSON.stringify(settings.body);
    return fetch(path, settings).then(async function (response) {
      const body = await response.json().catch(function () { return {}; });
      if (!response.ok) {
        const error = new Error(body.error && body.error.message ? body.error.message : 'The request could not be completed.');
        error.status = response.status;
        error.code = body.error && body.error.code;
        throw error;
      }
      return body;
    });
  }

  function setSession(user) {
    try {
      if (user) sessionStorage.setItem(sessionKey, JSON.stringify(user));
      else sessionStorage.removeItem(sessionKey);
    } catch (error) {}
  }

  function getSession() {
    try {
      const value = sessionStorage.getItem(sessionKey);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      return null;
    }
  }

  function dashboardPath(role) {
    const paths = {
      donor: '../blood360_donor_dashboard/code.html',
      patient: '../blood360_patient_recipient_dashboard/code.html',
      hospital: '../blood360_hospital_dashboard/code.html',
      blood_bank: '../blood360_blood_bank_dashboard/code.html',
      admin: '../blood360_admin_verification_dashboard/code.html'
    };
    return paths[role] || paths.donor;
  }

  window.Blood360Api = {
    request: request,
    getSession: getSession,
    setSession: setSession,
    dashboardPath: dashboardPath,
    register: function (body) { return request('/api/auth/register', { method: 'POST', body: body }); },
    login: function (body) {
      return request('/api/auth/login', { method: 'POST', body: body }).then(function (result) {
        setSession(result.user);
        return result;
      });
    },
    logout: function () {
      return request('/api/auth/logout', { method: 'POST', body: {} }).finally(function () { setSession(null); });
    },
    me: function () { return request('/api/auth/me'); },
    updateProfile: function (body) { return request('/api/auth/profile', { method: 'PATCH', body: body }); },
    searchInventory: function (body) { return request('/api/inventory/search', { method: 'POST', body: body }); },
    inventoryForBank: function (bankId) { return request('/api/inventory/' + encodeURIComponent(bankId)); },
    saveInventory: function (body) { return request('/api/inventory', { method: 'POST', body: body }); },
    nearbyBloodBanks: function (query) {
      const params = new URLSearchParams(query || {});
      return request('/api/blood-banks/nearby?' + params.toString());
    },
    nearbyHospitals: function (query) {
      const params = new URLSearchParams(query || {});
      return request('/api/hospitals/nearby?' + params.toString());
    },
    directoryBloodBanks: function (query) {
      const params = new URLSearchParams(query || {});
      return request('/api/directory/blood-banks?' + params.toString());
    },
    directoryHospitals: function (query) {
      const params = new URLSearchParams(query || {});
      return request('/api/directory/hospitals?' + params.toString());
    },
    searchDonors: function (body) { return request('/api/donors/search', { method: 'POST', body: body }); },
    createDonor: function (body) { return request('/api/donors', { method: 'POST', body: body }); },
    updateDonorProfile: function (body) { return request('/api/donors/profile', { method: 'PATCH', body: body }); },
    createRequest: function (body) { return request('/api/requests', { method: 'POST', body: body }); },
    getRequests: function () { return request('/api/requests'); },
    updateRequestStatus: function (id, status) {
      return request('/api/requests/' + encodeURIComponent(id) + '/status', { method: 'PATCH', body: { status: status } });
    },
    createAppointment: function (body) { return request('/api/appointments', { method: 'POST', body: body }); },
    getAppointments: function () { return request('/api/appointments'); },
    getDonations: function () { return request('/api/donations'); },
    getDonorInvitations: function () { return request('/api/donors/invitations'); },
    respondToInvitation: function (id, status) {
      return request('/api/donors/invitations/' + encodeURIComponent(id), { method: 'PATCH', body: { status: status } });
    },
    inviteDonor: function (id, body) {
      return request('/api/donors/' + encodeURIComponent(id) + '/invitations', { method: 'POST', body: body });
    },
    createCamp: function (body) { return request('/api/camps', { method: 'POST', body: body }); },
    getCamps: function (query) {
      const params = new URLSearchParams(query || {});
      return request('/api/camps?' + params.toString());
    },
    registerForCamp: function (id) {
      return request('/api/camps/' + encodeURIComponent(id) + '/register', { method: 'POST', body: {} });
    },
    getCampRegistrations: function () { return request('/api/camps/registrations'); },
    getNotifications: function () { return request('/api/notifications'); },
    markNotificationRead: function (id) {
      return request('/api/notifications/' + encodeURIComponent(id) + '/read', { method: 'PATCH', body: {} });
    },
    dashboard: function () { return request('/api/dashboard'); },
    adminStatistics: function () { return request('/api/admin/statistics'); },
    adminUsers: function (query) {
      const params = new URLSearchParams(query || {});
      return request('/api/admin/users?' + params.toString());
    },
    pendingVerifications: function () { return request('/api/admin/verifications'); },
    inventoryAlerts: function () { return request('/api/admin/inventory-alerts'); },
    auditLog: function (query) {
      const params = new URLSearchParams(query || {});
      return request('/api/admin/audit?' + params.toString());
    },
    verifyOrganization: function (organizationType, organizationId, status) {
      return request('/api/admin/verify', {
        method: 'PATCH',
        body: { organizationType: organizationType, organizationId: organizationId, status: status }
      });
    },
    setUserStatus: function (id, status) {
      return request('/api/admin/users/' + encodeURIComponent(id) + '/status', { method: 'PATCH', body: { status: status } });
    }
  };
})();
