(function () {
  'use strict';

  const routes = {
    home: 'blood360_home_main_dashboard',
    login: 'blood360_login_role_portal',
    register: 'blood360_create_account_registration',
    findBlood: 'blood360_find_blood_search_filter_results_page',
    findDonors: 'blood360_find_donors_privacy_protected',
    becomeDonor: 'blood360_become_a_donor_registration_form',
    emergency: 'blood360_emergency_blood_request_form',
    hospitals: 'blood360_nearby_hospitals',
    bloodBanks: 'blood360_nearby_blood_banks',
    camp: 'blood360_organize_a_donation_camp',
    eligibility: 'blood360_check_donation_eligibility',
    donorDashboard: 'blood360_donor_dashboard',
    hospitalDashboard: 'blood360_hospital_dashboard',
    bloodBankDashboard: 'blood360_blood_bank_dashboard',
    patientDashboard: 'blood360_patient_recipient_dashboard'
  };

  const aliases = {
    'blood360home.html': 'home',
    'blood360login.html': 'login',
    'blood360register.html': 'register',
    'blood360findblood.html': 'findBlood',
    'blood360finddonors.html': 'findDonors',
    'blood360bloodbanks.html': 'bloodBanks',
    'blood360hospitals.html': 'hospitals',
    'blood360organizecamp.html': 'camp',
    'blood360becomedonor.html': 'becomeDonor',
    'blood360emergencyrequest.html': 'emergency',
    'blood360eligibility.html': 'eligibility',
    'blood360donordashboard.html': 'donorDashboard',
    'blood360hospitaldashboard.html': 'hospitalDashboard',
    'blood360bloodbankdashboard.html': 'bloodBankDashboard'
  };

  const roleRoutes = {
    donor: 'donorDashboard',
    hospital: 'hospitalDashboard',
    blood_bank: 'bloodBankDashboard',
    patient: 'patientDashboard'
  };
  const roleKey = 'blood360-selected-role';
  let memoryRole = 'donor';

  function normalizeRole(role) {
    const value = String(role || '').toLowerCase().replace(/[\s/-]+/g, '_');
    if (value === 'recipient' || value === 'patient_recipient') return 'patient';
    if (value === 'bloodbank' || value === 'blood_bank') return 'blood_bank';
    return Object.prototype.hasOwnProperty.call(roleRoutes, value) ? value : 'donor';
  }

  function getRole() {
    try {
      return normalizeRole(sessionStorage.getItem(roleKey) || memoryRole);
    } catch (error) {
      console.warn('hemoLink could not read the selected frontend role from session storage.', error);
      return memoryRole;
    }
  }

  function setRole(role) {
    memoryRole = normalizeRole(role);
    try {
      sessionStorage.setItem(roleKey, memoryRole);
    } catch (error) {
      console.warn('hemoLink could not persist the selected frontend role for this session.', error);
    }
    return memoryRole;
  }

  function pageUrl(route) {
    const folder = routes[route];
    if (!folder) throw new Error('Unknown hemoLink route: ' + route);
    return new URL('../' + folder + '/code.html', window.location.href);
  }

  function navigate(route, options) {
    const settings = options || {};
    const destination = pageUrl(route);
    if (settings.search) destination.search = settings.search;
    if (settings.hash) destination.hash = settings.hash;
    window.location.assign(destination.href);
  }

  function navigateToDashboard(role, preview) {
    const selectedRole = setRole(role);
    const destination = pageUrl(roleRoutes[selectedRole]);
    if (preview) {
      destination.searchParams.set('preview', '1');
      destination.searchParams.set('role', selectedRole);
    }
    window.location.assign(destination.href);
  }

  function clearRole() {
    memoryRole = 'donor';
    try {
      sessionStorage.removeItem(roleKey);
    } catch (error) {
      console.warn('hemoLink could not clear the selected frontend role.', error);
    }
  }

  function rewriteGeneratedLinks() {
    document.querySelectorAll('a[href]').forEach(function (anchor) {
      const rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.charAt(0) === '#' || /^(https?:|mailto:|tel:|javascript:)/i.test(rawHref)) return;

      let generatedUrl;
      try {
        generatedUrl = new URL(rawHref, window.location.href);
      } catch (error) {
        console.warn('hemoLink left an invalid link unchanged: ' + rawHref, error);
        return;
      }

      const route = aliases[decodeURIComponent(generatedUrl.pathname.split('/').pop() || '').toLowerCase()];
      if (!route) return;

      const destination = pageUrl(route);
      destination.search = generatedUrl.search;
      destination.hash = generatedUrl.hash;
      anchor.href = destination.href;
    });
  }

  function wireRoleSelection() {
    document.addEventListener('click', function (event) {
      const link = event.target.closest('a[href]');
      if (link) {
        const label = (link.textContent || '').trim().toLowerCase();
        if (label === 'logout' || label === 'switch role') clearRole();
      }

      const button = event.target.closest('[data-role], [data-reg-role]');
      if (!button) return;
      setRole(button.dataset.role || button.dataset.regRole);
    }, true);

    const selectedRole = getRole();
    const loginChoice = document.querySelector('[data-role="' + selectedRole + '"]');
    if (loginChoice) loginChoice.click();
    const registerChoice = document.querySelector('[data-reg-role="' + selectedRole + '"]');
    if (registerChoice) registerChoice.click();

    const previewLink = document.getElementById('preview-dashboard-link');
    if (previewLink) {
      previewLink.addEventListener('click', function (event) {
        event.preventDefault();
        navigateToDashboard(getRole(), true);
      });
    }
  }

  function addMobileNavigation() {
    const nav = document.querySelector('header nav[aria-label="Primary Navigation"]');
    const header = nav && nav.closest('header');
    const themeToggle = nav && nav.parentElement.querySelector('#theme-toggle');
    const controls = themeToggle && themeToggle.parentElement;
    if (!nav || !header || !controls) return;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'xl:hidden w-9 h-9 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface flex items-center justify-center';
    toggle.setAttribute('aria-label', 'Open navigation menu');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">menu</span>';
    controls.insertBefore(toggle, controls.firstChild);

    const menu = document.createElement('nav');
    menu.setAttribute('aria-label', 'Mobile Navigation');
    menu.className = 'hidden xl:hidden border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-6 py-3 flex flex-col gap-2';
    nav.querySelectorAll('a').forEach(function (link) {
      const copy = link.cloneNode(true);
      copy.className = 'block rounded-lg px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container';
      menu.appendChild(copy);
    });
    controls.querySelectorAll('a[href]').forEach(function (link) {
      if (link.closest('nav[aria-label="Primary Navigation"]')) return;
      const copy = link.cloneNode(true);
      copy.className = 'block rounded-lg px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container';
      menu.appendChild(copy);
    });
    header.appendChild(menu);

    toggle.addEventListener('click', function () {
      const isOpen = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!isOpen));
      toggle.setAttribute('aria-label', isOpen ? 'Open navigation menu' : 'Close navigation menu');
      toggle.querySelector('.material-symbols-outlined').textContent = isOpen ? 'menu' : 'close';
      menu.classList.toggle('hidden', isOpen);
    });
  }

  function showPreviewNotice() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('preview') !== '1' || !document.querySelector('main')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'max-w-7xl mx-auto w-full px-6 pt-4';
    wrapper.innerHTML = '<p class="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-4 py-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface" role="status">Frontend preview only — no account has been authenticated and no data has been saved.</p>';
    document.querySelector('main').parentNode.insertBefore(wrapper, document.querySelector('main'));
  }

  function wireDirectorySearch() {
    const field = document.querySelector('input[type="search"]');
    if (!field) return;
    const main = field.closest('main');
    const section = main && main.querySelector('section');
    const message = section && section.querySelector('p');
    if (!message) return;
    const initialText = message.textContent.trim();
    field.addEventListener('input', function () {
      const query = field.value.trim();
      message.textContent = query
        ? 'No live directory data is connected yet. The search for "' + query + '" will be applied when the directory API is available.'
        : initialText;
    });
  }

  rewriteGeneratedLinks();
  wireRoleSelection();
  addMobileNavigation();
  showPreviewNotice();
  wireDirectorySearch();

  window.Blood360Navigation = {
    routes: routes,
    getRole: getRole,
    setRole: setRole,
    navigate: navigate,
    navigateToDashboard: navigateToDashboard
  };
}());
