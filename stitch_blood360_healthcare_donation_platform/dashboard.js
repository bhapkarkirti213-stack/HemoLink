(function () {
  'use strict';

  const api = window.Blood360Api;
  const roleByPath = {
    blood360_donor_dashboard: 'donor',
    blood360_patient_recipient_dashboard: 'patient',
    blood360_hospital_dashboard: 'hospital',
    blood360_blood_bank_dashboard: 'blood_bank',
    blood360_admin_verification_dashboard: 'admin'
  };
  const role = roleByPath[window.location.pathname.split('/').slice(-2, -1)[0]];
  if (!api || !role) return;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function statusMessage(text, isError) {
    let message = document.getElementById('dashboard-message');
    if (!message) {
      message = node('p', 'rounded-lg border px-4 py-3 text-body-md');
      message.id = 'dashboard-message';
      message.setAttribute('role', 'status');
      const main = document.querySelector('main');
      if (main) main.prepend(message);
    }
    message.textContent = text;
    message.classList.toggle('border-critical', Boolean(isError));
    message.classList.toggle('border-success', !isError);
  }

  function renderPanel(id, items, renderItem, emptyText) {
    const panel = document.getElementById(id);
    if (!panel) return;
    panel.querySelectorAll('[data-live-content]').forEach((item) => item.remove());
    Array.from(panel.children).forEach((child) => { child.hidden = true; });
    const content = node('div', 'flex flex-col gap-3');
    content.dataset.liveContent = 'true';
    if (!items.length) {
      content.appendChild(node('p', 'rounded-lg border border-light-outline-variant p-5 text-body-md', emptyText));
    } else {
      items.forEach((item) => content.appendChild(renderItem(item)));
    }
    panel.appendChild(content);
  }

  function card(title, details) {
    const article = node('article', 'rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 flex flex-col gap-2');
    article.appendChild(node('h3', 'font-headline text-title-md', title));
    details.forEach((detail) => article.appendChild(node('p', 'text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant', detail)));
    return article;
  }

  function actionButton(label, action) {
    const button = node('button', 'self-start rounded-full bg-light-primary px-4 py-2 text-light-on-primary text-label-lg', label);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  }

  function renderRequests(rows, bank) {
    return rows.map((request) => {
      const item = card(
        `${request.bloodGroup} ${request.component} · ${request.unitsRequired} unit(s)`,
        [`${request.hospitalName}, ${request.city}`, `Urgency: ${request.urgency}`, `Status: ${request.status}`]
      );
      if (bank) {
        const transitions = {
          submitted: 'under_review',
          under_review: 'notified',
          notified: 'accepted',
          accepted: 'dispatched',
          dispatched: 'fulfilled'
        };
        const next = transitions[request.status];
        if (next) item.appendChild(actionButton(next === 'under_review' ? 'Review request' : next, async function () {
          try {
            await api.updateRequestStatus(request.id, next);
            statusMessage(`Request #${request.id} updated to ${next}.`, false);
            load();
          } catch (error) {
            statusMessage(error.message, true);
          }
        }));
      }
      return item;
    });
  }

  function appendSummary(data) {
    const main = document.querySelector('main');
    if (!main) return;
    const summary = node('section', 'grid grid-cols-2 md:grid-cols-4 gap-3');
    summary.setAttribute('aria-label', 'Live dashboard statistics');
    const entries = Object.entries(data).filter((entry) => typeof entry[1] === 'number');
    entries.forEach(([label, value]) => {
      const tile = node('article', 'rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4');
      tile.appendChild(node('p', 'text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant', label.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)));
      tile.appendChild(node('p', 'font-mono text-title-lg tabular-nums', String(value)));
      summary.appendChild(tile);
    });
    const existing = document.getElementById('live-statistics');
    if (existing) existing.remove();
    summary.id = 'live-statistics';
    main.prepend(summary);
  }

  async function load() {
    try {
      const me = await api.me();
      if (me.role !== role) {
        window.location.assign(api.dashboardPath(me.role));
        return;
      }
      document.title = `hemoLink — ${me.name || role} Dashboard`;
      const dashboard = await api.dashboard();
      appendSummary(dashboard);
      if (role === 'donor') {
        const availabilityButton = document.getElementById('availability-btn');
        const availabilityLabel = document.getElementById('availability-label');
        if (dashboard.profile && availabilityButton) {
          const available = dashboard.profile.availabilityStatus === 'available';
          availabilityButton.dataset.available = String(available);
          if (availabilityLabel) {
            availabilityLabel.textContent = available ? 'Available for Requests' : 'Availability Paused';
          }
        }
        const [donations, invitations, appointments, camps, notifications] = await Promise.all([
          api.getDonations(), api.getDonorInvitations(), api.getAppointments(),
          api.getCamps(), api.getNotifications()
        ]);
        renderPanel('panel-history', donations.data || [], (record) => card(
          `${record.bloodGroup} ${record.component}`,
          [`Status: ${record.donation_status}`, `Donated: ${record.donated_at || 'Not recorded'}`]
        ), 'No donation history is recorded yet.');
        renderPanel('panel-requests', invitations.data || [], (invitation) => {
          const item = card(
            invitation.blood_bank_name || 'Donation invitation',
            [`Request: ${invitation.blood_request_id || 'general invitation'}`, `Status: ${invitation.invitation_status}`]
          );
          if (invitation.invitation_status === 'pending') {
            ['accepted', 'declined'].forEach((status) => item.appendChild(actionButton(status, async function () {
              try {
                await api.respondToInvitation(invitation.id, status);
                statusMessage(`Invitation ${status}.`, false);
                load();
              } catch (error) {
                statusMessage(error.message, true);
              }
            })));
          }
          return item;
        }, 'No donation invitations are waiting for you.');
        const campPanel = node('div', 'flex flex-col gap-3');
        campPanel.appendChild(node('h2', 'font-headline text-title-lg', 'Upcoming donation camps'));
        (camps.data || []).forEach((camp) => {
          const item = card(camp.campName || camp.organizationName, [
            `${camp.city} · ${camp.campDate}`,
            camp.availableCapacity == null ? 'Capacity not specified' : `${camp.availableCapacity} places remaining`
          ]);
          item.appendChild(actionButton('Register for camp', async function () {
            try {
              await api.registerForCamp(camp.id);
              statusMessage('Camp registration confirmed.', false);
              load();
            } catch (error) {
              statusMessage(error.message, true);
            }
          }));
          campPanel.appendChild(item);
        });
        const appointmentBlock = node('div', 'flex flex-col gap-3');
        appointmentBlock.appendChild(node('h2', 'font-headline text-title-lg', 'Your appointments'));
        if (!(appointments.data || []).length) {
          appointmentBlock.appendChild(node('p', 'text-body-md', 'No appointments are scheduled.'));
        } else {
          appointments.data.forEach((appointment) => appointmentBlock.appendChild(card(
            `Appointment ${appointment.id}`,
            [`Status: ${appointment.appointment_status}`, `Scheduled: ${appointment.scheduled_at}`]
          )));
        }
        const overview = document.getElementById('panel-overview');
        if (overview) {
          overview.querySelectorAll('[data-dashboard-extra]').forEach((item) => item.remove());
          campPanel.dataset.dashboardExtra = 'true';
          appointmentBlock.dataset.dashboardExtra = 'true';
          overview.append(campPanel, appointmentBlock);
        }
        if (notifications.unreadCount) statusMessage(`${notifications.unreadCount} unread notification(s).`, false);
      } else if (role === 'patient' || role === 'hospital' || role === 'blood_bank') {
        const requests = await api.getRequests();
        if (role === 'patient') {
          renderPanel('panel-track', requests.data || [], (row) => card(
            `${row.bloodGroup} ${row.component} request`,
            [`${row.unitsRequired} unit(s) · ${row.city}`, `Status: ${row.status}`]
          ), 'No blood requests have been submitted.');
          const notifications = await api.getNotifications();
          renderPanel('panel-notifications', notifications.data || [], (notice) => {
            const item = card(notice.title, [notice.message || '', notice.createdAt]);
            if (!notice.read) item.appendChild(actionButton('Mark as read', async function () {
              try {
                await api.markNotificationRead(notice.id);
                load();
              } catch (error) {
                statusMessage(error.message, true);
              }
            }));
            return item;
          }, 'No notifications yet.');
        } else if (role === 'hospital') {
          renderPanel('panel-active', (requests.data || []).filter((row) =>
            !['fulfilled', 'cancelled', 'rejected', 'expired'].includes(row.status)),
          (row) => card(
            `${row.bloodGroup} ${row.component} · ${row.unitsRequired} unit(s)`,
            [`${row.hospitalName}, ${row.city}`, `Status: ${row.status}`]
          ), 'No active requests.');
          renderPanel('panel-history', (requests.data || []).filter((row) =>
            ['fulfilled', 'cancelled', 'rejected', 'expired'].includes(row.status)),
          (row) => card(`${row.bloodGroup} ${row.component}`, [`Status: ${row.status}`, row.createdAt]),
          'No completed request history.');
        } else {
          const organization = dashboard.organization;
          if (organization) {
            const inventory = await api.inventoryForBank(organization.id);
            renderPanel('panel-inventory', inventory.data || [], (entry) => card(
              `${entry.bloodGroup} ${entry.component} · ${entry.units_available} available`,
              [`Batch ${entry.batch_number}`, `Expires ${entry.expires_on}`, entry.inventory_status]
            ), 'No inventory entries are available.');
          }
          renderPanel('panel-requests', requests.data || [], (row) => renderRequests([row], true)[0],
            'No matching hospital requests.');
          const appointments = await api.getAppointments();
          renderPanel('panel-appointments', appointments.data || [], (appointment) => card(
            `Appointment ${appointment.id}`,
            [`Status: ${appointment.appointment_status}`, `Scheduled: ${appointment.scheduled_at}`]
          ), 'No appointments are scheduled.');
        }
      } else if (role === 'admin') {
        const [stats, users, verifications, alerts, audit] = await Promise.all([
          api.adminStatistics(), api.adminUsers({ limit: 50 }), api.pendingVerifications(),
          api.inventoryAlerts(), api.auditLog({ limit: 30 })
        ]);
        appendSummary(stats);
        renderPanel('panel-users', users.data || [], (user) => {
          const item = card(`User #${user.id} · ${user.role}`, [`Status: ${user.account_status}`, user.created_at]);
          const next = user.account_status === 'active' ? 'suspended' : 'active';
          item.appendChild(actionButton(next, async function () {
            try {
              await api.setUserStatus(user.id, next);
              statusMessage(`User ${user.id} is now ${next}.`, false);
              load();
            } catch (error) {
              statusMessage(error.message, true);
            }
          }));
          return item;
        }, 'No users found.');
        renderPanel('panel-hospitals', (verifications.data || []).filter((item) => item.organization_type === 'hospital'),
          (item) => verificationCard(item), 'No pending hospital verifications.');
        renderPanel('panel-banks', (verifications.data || []).filter((item) => item.organization_type === 'blood_bank'),
          (item) => verificationCard(item), 'No pending blood bank verifications.');
        renderPanel('panel-monitoring', (alerts.data || []).map((item) => ({
          ...item,
          summary: `${item.blood_group} ${item.component} · ${item.available_units} units · expires ${item.expires_on}`
        })).concat((audit.data || []).map((item) => ({
          id: item.id,
          blood_bank_name: 'Audit event',
          summary: `${item.action} · ${item.entity_type} #${item.entity_id} · ${item.created_at}`
        }))), (item) => card(item.blood_bank_name, [item.summary]), 'No current inventory alerts or audit events.');
      }
    } catch (error) {
      statusMessage(error.message || 'Dashboard data could not be loaded.', true);
      if (error.status === 401) {
        api.setSession(null);
        window.location.assign('../blood360_login_role_portal/code.html');
      }
    }
  }

  function verificationCard(item) {
    const entry = card(item.name, [`${item.city}, ${item.state}`, `Status: ${item.verification_status}`]);
    ['verified', 'rejected'].forEach((status) => entry.appendChild(actionButton(status, async function () {
      try {
        await api.verifyOrganization(item.organization_type, item.id, status);
        statusMessage(`${item.name} marked ${status}.`, false);
        load();
      } catch (error) {
        statusMessage(error.message, true);
      }
    })));
    return entry;
  }

  load();
}());
