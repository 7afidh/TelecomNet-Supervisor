let trafficChart;
let statusChart;
let csrfToken = "";
let currentUser = null;
let refreshTimer = null;
let editingUserId = null;
let auditLogsData = [];

const roleLabels = {
  admin: "Administrateur",
  technician: "Technicien réseau",
  manager: "Responsable réseau",
  support: "Support client"
};

function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2800);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function statusLabel(status) {
  const labels = {
    online: "En ligne",
    warning: "Avertissement",
    offline: "Hors ligne",
    unknown: "Inconnu"
  };
  return labels[status] || "Inconnu";
}

// REQUÊTES API AVEC PROTECTION CSRF
async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };

  if ((options.method || "GET").toUpperCase() !== "GET") {
    headers["X-CSRF-Token"] = csrfToken;
  }

  return fetch(url, {
    ...options,
    headers,
    credentials: "same-origin"
  });
}

async function readApiResponse(response) {
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || "Une erreur est survenue.");
  }
  return result;
}

// CONNEXION
function showLogin(message = "") {
  currentUser = null;
  csrfToken = "";
  editingUserId = null;
  document.body.classList.remove("authenticated");

  const loginError = document.getElementById("loginError");
  const loginPassword = document.getElementById("loginPassword");
  if (loginError) loginError.textContent = message;
  if (loginPassword) loginPassword.value = "";

  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function showDashboard(user, token) {
  currentUser = user;
  csrfToken = token;
  document.body.classList.add("authenticated");

  document.getElementById("currentUsername").textContent = user.username;
  document.getElementById("currentRole").textContent =
    roleLabels[user.role] || user.role;
  document.getElementById("welcomeUsername").textContent = user.username;
  document.getElementById("userAvatar").textContent =
    user.username.substring(0, 2).toUpperCase();

  const canAddEquipment = ["admin", "technician"].includes(user.role);
  document.getElementById("openModal").hidden = !canAddEquipment;

  const usersLink = document.getElementById("usersNavLink");
  if (usersLink) usersLink.hidden = user.role !== "admin";
  const auditLink = document.getElementById("auditNavLink");
  if (auditLink) auditLink.hidden = user.role !== "admin";

  // Revenir à la vue générale après connexion.
  const usersSection = document.getElementById("users");
  if (usersSection) usersSection.style.display = "none";
  const auditSection = document.getElementById("auditLogs");
  if (auditSection) auditSection.style.display = "none";


  [
    document.querySelector(".welcome-row"),
    document.getElementById("overview"),
    document.getElementById("performance"),
    document.getElementById("equipment")
  ].forEach(section => {
    if (section) section.style.display = "";
  });

  document.querySelectorAll(".nav-link").forEach(link => {
    link.classList.toggle("active", link.getAttribute("href") === "#overview");
  });

  const pageTitle = document.querySelector(".topbar h1");
  if (pageTitle) pageTitle.textContent = "Vue générale";

  loadDashboard();
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(loadDashboard, 30000);
}

// ÉVÉNEMENT DE CONNEXION
document.getElementById("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = document.getElementById("loginButton");
  const errorBox = document.getElementById("loginError");

  errorBox.textContent = "";
  button.disabled = true;
  button.textContent = "Connexion en cours...";
  const payload = Object.fromEntries(new FormData(form).entries());

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload)
    });
    const result = await readApiResponse(response);
    showDashboard(result.user, result.csrf_token);
    form.reset();
    showToast("Connexion réussie. Bienvenue !");
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Se connecter";
  }
});

// AFFICHER / MASQUER LE MOT DE PASSE
document.getElementById("togglePassword").addEventListener("click", () => {
  const password = document.getElementById("loginPassword");
  const button = document.getElementById("togglePassword");
  const visible = password.type === "password";
  password.type = visible ? "text" : "password";
  button.textContent = visible ? "Masquer" : "Afficher";
});

// DÉCONNEXION
document.getElementById("logoutButton").addEventListener("click", async () => {
  try {
    const response = await apiFetch("/api/auth/logout", { method: "POST" });
    await readApiResponse(response);
    showLogin();
    showToast("Déconnexion réussie.");
  } catch (error) {
    showToast(error.message);
  }
});

// AFFICHAGE DES ÉQUIPEMENTS
function renderEquipment(items) {
  const tbody = document.getElementById("equipmentRows");
  if (!items.length) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="empty">Aucun équipement enregistré.</td></tr>';
    return;
  }

  tbody.innerHTML = items.map(item => `
    <tr>
      <td class="equip-name">${escapeHtml(item.name)}</td>
      <td>${escapeHtml(item.ip_address)}</td>
      <td>${escapeHtml(item.equipment_type)}</td>
      <td>${escapeHtml(item.location)}</td>
      <td>
        <span class="status status-${escapeHtml(item.status)}">
          ${statusLabel(item.status)}
        </span>
      </td>
    </tr>
  `).join("");
}
// GRAPHIQUES
function renderCharts(data) {
  const chartText = "#8995ad";
  const equipment = data.equipment || {};

  const trafficCanvas = document.getElementById("trafficChart");
  const statusCanvas = document.getElementById("statusChart");

  if (trafficCanvas) {
    if (trafficChart) trafficChart.destroy();

    trafficChart = new Chart(trafficCanvas, {
      type: "line",
      data: {
        labels: [
          "08h", "09h", "10h", "11h", "12h", "13h",
          "14h", "15h", "16h", "17h", "18h", "19h"
        ],
        datasets: [{
          label: "Trafic réseau (démonstration)",
          data: data.traffic_demo || [12, 18, 15, 25, 22, 30, 27, 35, 31, 40, 36, 45],
          borderColor: "#31c6b2",
          backgroundColor: "rgba(49,198,178,.12)",
          fill: true,
          tension: .4,
          pointRadius: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: chartText }
          }
        },
        scales: {
          x: {
            ticks: { color: chartText },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: { color: chartText },
            grid: { color: "rgba(137,149,173,.12)" }
          }
        }
      }
    });
  }

  if (statusCanvas) {
    if (statusChart) statusChart.destroy();

    statusChart = new Chart(statusCanvas, {
      type: "doughnut",
      data: {
        labels: ["En ligne", "Avertissement", "Hors ligne"],
        datasets: [{
          data: [
            equipment.online || 0,
            equipment.warning || 0,
            equipment.offline || 0
          ],
          backgroundColor: ["#39c98a", "#f2b75b", "#f16f7b"],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "74%",
        plugins: {
          legend: {
            display: true,
            position: "bottom",
            labels: { color: chartText }
          }
        }
      }
    });
  }
}

// CHARGEMENT DU TABLEAU DE BORD
async function loadDashboard() {
  if (!currentUser) return;

  try {
    const response = await apiFetch("/api/dashboard");

    if (response.status === 401) {
      showLogin("Votre session a expiré. Veuillez vous reconnecter.");
      return;
    }

    const data = await readApiResponse(response);
    const equipment = data.equipment || {};

    document.getElementById("totalEquipment").textContent =
      equipment.total ?? 0;

    document.getElementById("onlineEquipment").textContent =
      equipment.online ?? 0;

    document.getElementById("warningEquipment").textContent =
      equipment.warning ?? 0;

    document.getElementById("offlineEquipment").textContent =
      equipment.offline ?? 0;

    const recentEquipment = data.recent_equipment || [];
    renderEquipment(recentEquipment);
    renderCharts(data);

  } catch (error) {
    console.error("Erreur dashboard :", error);
    showToast("Impossible de charger le tableau de bord : " + error.message);
  }
}


// AJOUT D'ÉQUIPEMENT
document.getElementById("openModal").addEventListener("click", () => {
  if (!currentUser || !["admin", "technician"].includes(currentUser.role)) return;
  document.getElementById("equipmentModal").classList.add("show");
});

document.getElementById("closeModal").addEventListener("click", closeModal);

document.getElementById("equipmentModal").addEventListener("click", event => {
  if (event.target.id === "equipmentModal") closeModal();
});

function closeModal() {
  document.getElementById("equipmentModal").classList.remove("show");
  document.getElementById("formError").textContent = "";
}

document.getElementById("equipmentForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = Object.fromEntries(new FormData(form).entries());
  const errorBox = document.getElementById("formError");
  errorBox.textContent = "";

  try {
    const response = await apiFetch("/api/equipment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await readApiResponse(response);
    form.reset();
    closeModal();
    await loadDashboard();
    showToast(result.message || "Équipement ajouté avec succès.");
  } catch (error) {
    errorBox.textContent = error.message;
  }
});

// ==================================================
// GESTION DES UTILISATEURS
// ==================================================

// NAVIGATION ENTRE LES SECTIONS

function showSection(sectionId) {

  const sections = {
    overview: document.getElementById("overview"),
    equipment: document.getElementById("equipment"),
    incidents: document.getElementById("incidents"),
    performance: document.getElementById("performance"),
    users: document.getElementById("users"),
    auditLogs: document.getElementById("auditLogs")
  };

  const welcomeRow = document.querySelector(".welcome-row");

  // Vérification des autorisations
  if (
    ["users", "auditLogs"].includes(sectionId) &&
    (!currentUser || currentUser.role !== "admin")
  ) {
    showToast("Accès réservé à l'administrateur.");
    return;
  }

  // Masquer toutes les sections
  Object.values(sections).forEach(section => {
    if (section) {
      section.style.display = "none";
    }
  });

  // Masquer également le bloc de bienvenue
  if (welcomeRow) {
    welcomeRow.style.display = "none";
  }

  // Afficher uniquement la section demandée
  if (sections[sectionId]) {
    sections[sectionId].style.display = "block";
  }

  // Afficher le bloc de bienvenue uniquement sur la vue générale
  if (sectionId === "overview" && welcomeRow) {
    welcomeRow.style.display = "";
  }

  // Charger les données nécessaires
  if (sectionId === "users") {
    loadUsers();
  }

  if (sectionId === "auditLogs") {
    loadAuditLogs();
  }

  // Mise à jour du menu actif
  document.querySelectorAll(".nav-link").forEach(link => {
    link.classList.toggle(
      "active",
      link.getAttribute("href") === `#${sectionId}`
    );
  });

  // Mise à jour du titre
  const titles = {
    overview: "Vue générale",
    equipment: "Équipements",
    incidents: "Incidents",
    performance: "Performances",
    users: "Gestion des utilisateurs",
    auditLogs: "Journal d'audit"
  };

  const pageTitle = document.querySelector(".topbar h1");

  if (pageTitle) {
    pageTitle.textContent = titles[sectionId] || "Vue générale";
  }
}

// ==================================================
// GESTION DES CLICS DU MENU DE NAVIGATION
// ==================================================

document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", event => {
    event.preventDefault();

    const href = link.getAttribute("href");

    if (!href || !href.startsWith("#")) return;

    const sectionId = href.substring(1);

    showSection(sectionId);
  });
});

// CHARGER LES UTILISATEURS
async function loadUsers() {
  if (!currentUser || currentUser.role !== "admin") return;

  const tbody = document.getElementById("userRows");

  tbody.innerHTML =
    '<tr><td colspan="5" class="empty">Chargement...</td></tr>';

  try {
    const response = await apiFetch("/api/users");
    const users = await readApiResponse(response);

    if (!users.length) {
      tbody.innerHTML =
        '<tr><td colspan="5" class="empty">Aucun utilisateur trouvé.</td></tr>';
      return;
    }

    tbody.innerHTML = users.map(user => {
      const active = Number(user.is_active) === 1;

      return `
        <tr>
          <td class="equip-name">${escapeHtml(user.username)}</td>
          <td>${escapeHtml(roleLabels[user.role] || user.role)}</td>
          <td>${escapeHtml(user.created_at || "—")}</td>
          <td>
            <span class="status ${active ? "status-online" : "status-offline"}">
              ${active ? "Actif" : "Désactivé"}
            </span>
          </td>
          <td>
            <button
              type="button"
              class="user-action-btn"
              data-action="edit-user"
              data-id="${Number(user.id)}"
              data-username="${escapeHtml(user.username)}"
              data-role="${escapeHtml(user.role)}">
              Modifier
            </button>

            <button
              type="button"
              class="user-action-btn"
              data-action="toggle-user"
              data-id="${Number(user.id)}"
              data-active="${active ? "false" : "true"}">
              ${active ? "Désactiver" : "Activer"}
            </button>
          </td>
        </tr>
      `;
    }).join("");

  } catch (error) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="empty">Erreur de chargement des utilisateurs.</td></tr>';

    showToast(error.message);
  }
}

// ACTIONS DES BOUTONS DE LA LISTE UTILISATEURS
document.getElementById("userRows").addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");

  if (!button) return;

  if (button.dataset.action === "edit-user") {
    editUser(
      Number(button.dataset.id),
      button.dataset.username,
      button.dataset.role
    );

  } else if (button.dataset.action === "toggle-user") {
    toggleUserStatus(
      Number(button.dataset.id),
      button.dataset.active === "true"
    );
  }
});

// ==================================================
// JOURNAL D'AUDIT ET FILTRES
// ==================================================

// AFFICHER LES OPÉRATIONS
function renderAuditLogs(logs) {
  const tbody = document.getElementById("auditLogRows");
  if (!tbody) return;

  if (!logs.length) {
    tbody.innerHTML =
      '<tr><td colspan="4" class="empty">Aucune opération trouvée.</td></tr>';
    return;
  }

  tbody.innerHTML = logs.map(log => {
    let dateDisplay = log.created_at || "—";

    if (log.created_at) {
      const date = new Date(log.created_at.replace(" ", "T"));

      if (!Number.isNaN(date.getTime())) {
        dateDisplay = date.toLocaleString("fr-FR");
      }
    }

    return `
      <tr>
        <td class="equip-name">
          ${escapeHtml(log.username || "Utilisateur supprimé")}
        </td>
        <td>
          <span class="status status-online">
            ${escapeHtml(log.action)}
          </span>
        </td>
        <td>${escapeHtml(log.details || "—")}</td>
        <td>${escapeHtml(dateDisplay)}</td>
      </tr>
    `;
  }).join("");
}

// APPLIQUER LES FILTRES
function filterAuditLogs() {
  const searchInput = document.getElementById("auditSearch");
  const userFilter = document.getElementById("auditUserFilter");
  const actionFilter = document.getElementById("auditActionFilter");

  if (!searchInput || !userFilter || !actionFilter) return;

  const search = searchInput.value.trim().toLowerCase();
  const selectedUser = userFilter.value;
  const selectedAction = actionFilter.value;

  const filteredLogs = auditLogsData.filter(log => {
    const username = (log.username || "").toLowerCase();
    const action = (log.action || "").toLowerCase();
    const details = (log.details || "").toLowerCase();

    const matchesSearch =
      username.includes(search) ||
      action.includes(search) ||
      details.includes(search);

    const matchesUser =
      !selectedUser || log.username === selectedUser;

    const matchesAction =
      !selectedAction || log.action === selectedAction;

    return matchesSearch && matchesUser && matchesAction;
  });

  renderAuditLogs(filteredLogs);
}

// REMPLIR LES LISTES DE FILTRES
function populateAuditFilters() {
  const userFilter = document.getElementById("auditUserFilter");
  const actionFilter = document.getElementById("auditActionFilter");

  if (!userFilter || !actionFilter) return;

  const selectedUser = userFilter.value;
  const selectedAction = actionFilter.value;

  const users = [...new Set(
    auditLogsData
      .map(log => log.username)
      .filter(Boolean)
  )].sort();

  const actions = [...new Set(
    auditLogsData
      .map(log => log.action)
      .filter(Boolean)
  )].sort();

  userFilter.innerHTML =
    '<option value="">Tous les utilisateurs</option>' +
    users.map(user =>
      `<option value="${escapeHtml(user)}">${escapeHtml(user)}</option>`
    ).join("");

  actionFilter.innerHTML =
    '<option value="">Toutes les actions</option>' +
    actions.map(action =>
      `<option value="${escapeHtml(action)}">${escapeHtml(action)}</option>`
    ).join("");

  if (users.includes(selectedUser)) {
    userFilter.value = selectedUser;
  }

  if (actions.includes(selectedAction)) {
    actionFilter.value = selectedAction;
  }
}

// CHARGER LES OPÉRATIONS DEPUIS L'API
async function loadAuditLogs() {
  if (!currentUser || currentUser.role !== "admin") return;

  const tbody = document.getElementById("auditLogRows");
  if (!tbody) return;

  tbody.innerHTML =
    '<tr><td colspan="4" class="empty">Chargement du journal...</td></tr>';

  try {
    const response = await apiFetch("/api/audit-logs");

    if (response.status === 401) {
      showLogin("Votre session a expiré. Veuillez vous reconnecter.");
      return;
    }

    const logs = await readApiResponse(response);

    auditLogsData = logs;

    populateAuditFilters();
    filterAuditLogs();

  } catch (error) {
    console.error("Erreur journal d'audit :", error);

    tbody.innerHTML =
      '<tr><td colspan="4" class="empty">Erreur de chargement du journal.</td></tr>';

    showToast(error.message);
  }
}

// ÉVÉNEMENTS DES FILTRES
const auditSearch = document.getElementById("auditSearch");
const auditUserFilter = document.getElementById("auditUserFilter");
const auditActionFilter = document.getElementById("auditActionFilter");
const resetAuditFilters = document.getElementById("resetAuditFilters");

if (auditSearch) {
  auditSearch.addEventListener("input", filterAuditLogs);
}

if (auditUserFilter) {
  auditUserFilter.addEventListener("change", filterAuditLogs);
}

if (auditActionFilter) {
  auditActionFilter.addEventListener("change", filterAuditLogs);
}

if (resetAuditFilters) {
  resetAuditFilters.addEventListener("click", () => {
    if (auditSearch) auditSearch.value = "";
    if (auditUserFilter) auditUserFilter.value = "";
    if (auditActionFilter) auditActionFilter.value = "";

    filterAuditLogs();
  });
}

// BOUTON ACTUALISER
const refreshAuditButton = document.getElementById("refreshAuditLogs");

if (refreshAuditButton) {
  refreshAuditButton.addEventListener("click", loadAuditLogs);
}

// ==================================================
// EXPORTATION DU JOURNAL D'AUDIT EN CSV
// ==================================================

function exportAuditLogsCSV() {
  if (!currentUser || currentUser.role !== "admin") {
    showToast("Accès réservé à l'administrateur.");
    return;
  }

  const search = document.getElementById("auditSearch")?.value
    .trim()
    .toLowerCase() || "";

  const selectedUser =
    document.getElementById("auditUserFilter")?.value || "";

  const selectedAction =
    document.getElementById("auditActionFilter")?.value || "";

  // Respecter les filtres actuellement appliqués
  const filteredLogs = auditLogsData.filter(log => {
    const username = (log.username || "").toLowerCase();
    const action = (log.action || "").toLowerCase();
    const details = (log.details || "").toLowerCase();

    const matchesSearch =
      username.includes(search) ||
      action.includes(search) ||
      details.includes(search);

    const matchesUser =
      !selectedUser || log.username === selectedUser;

    const matchesAction =
      !selectedAction || log.action === selectedAction;

    return matchesSearch && matchesUser && matchesAction;
  });

  if (!filteredLogs.length) {
    showToast("Aucune opération à exporter.");
    return;
  }

  // Échapper les valeurs pour le format CSV
  function csvCell(value) {
    let text = String(value ?? "");

    // Éviter l'interprétation des cellules comme formules Excel
    if (/^[\s]*[=+\-@]/.test(text)) {
      text = "'" + text;
    }

    return '"' + text.replace(/"/g, '""') + '"';
  }

  const headers = [
    "Utilisateur",
    "Action",
    "Détails",
    "Date et heure"
  ];

  const rows = filteredLogs.map(log => [
    log.username || "Utilisateur supprimé",
    log.action || "",
    log.details || "",
    log.created_at || ""
  ]);

  const csvContent = [
    headers,
    ...rows
  ].map(row => row.map(csvCell).join(";")).join("\r\n");

  // BOM pour assurer la bonne lecture des accents dans Excel
  const blob = new Blob(
    ["\uFEFF" + csvContent],
    { type: "text/csv;charset=utf-8;" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "journal_audit_telecomnet.csv";

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);

  showToast("Exportation CSV réussie.");
}

// ÉVÉNEMENT DU BOUTON EXPORTER
const exportAuditButton = document.getElementById("exportAuditLogs");

if (exportAuditButton) {
  exportAuditButton.addEventListener("click", exportAuditLogsCSV);
}


// OUVRIR LE MODAL POUR AJOUTER UN UTILISATEUR
document.getElementById("openUserModal").addEventListener("click", () => {
  if (!currentUser || currentUser.role !== "admin") return;

  editingUserId = null;

  const form = document.getElementById("userForm");
  form.reset();

  const passwordInput = document.getElementById("userPassword");
  passwordInput.required = true;
  passwordInput.placeholder = "Mot de passe";

  document.getElementById("userModalTitle").textContent =
    "Ajouter un utilisateur";

  document.getElementById("userFormError").textContent = "";

  document.getElementById("userModal").classList.add("show");
});

// MODIFIER UN UTILISATEUR
function editUser(id, username, role) {
  if (!currentUser || currentUser.role !== "admin") return;

  editingUserId = id;

  const form = document.getElementById("userForm");
  form.reset();

  document.getElementById("userUsername").value = username;
  document.getElementById("userRole").value = role;

  const passwordInput = document.getElementById("userPassword");
  passwordInput.value = "";
  passwordInput.required = false;
  passwordInput.placeholder =
    "Laisser vide pour conserver le mot de passe";

  document.getElementById("userModalTitle").textContent =
    "Modifier l'utilisateur";

  document.getElementById("userFormError").textContent = "";

  document.getElementById("userModal").classList.add("show");
}

// FERMER LE MODAL UTILISATEUR
function closeUserModal() {
  document.getElementById("userModal").classList.remove("show");
  document.getElementById("userFormError").textContent = "";
  document.getElementById("userForm").reset();

  const passwordInput = document.getElementById("userPassword");
  passwordInput.required = true;
  passwordInput.placeholder = "Mot de passe";

  editingUserId = null;
}

document.getElementById("closeUserModal").addEventListener(
  "click",
  closeUserModal
);

document.getElementById("userModal").addEventListener("click", event => {
  if (event.target.id === "userModal") {
    closeUserModal();
  }
});

// ENREGISTRER OU MODIFIER UN UTILISATEUR
document.getElementById("userForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser || currentUser.role !== "admin") return;

  const form = event.currentTarget;
  const errorBox = document.getElementById("userFormError");
  const submitButton = form.querySelector('button[type="submit"]');

  const payload = {
    username: document.getElementById("userUsername").value.trim(),
    password: document.getElementById("userPassword").value,
    role: document.getElementById("userRole").value
  };

  errorBox.textContent = "";
  submitButton.disabled = true;

  const isEditing = editingUserId !== null;

  try {
    const url = isEditing
      ? `/api/users/${editingUserId}`
      : "/api/users";

    const response = await apiFetch(url, {
      method: isEditing ? "PUT" : "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const result = await readApiResponse(response);

    closeUserModal();
    await loadUsers();

    showToast(
      result.message ||
      (isEditing
        ? "Utilisateur modifié."
        : "Utilisateur créé.")
    );

  } catch (error) {
    errorBox.textContent = error.message;

  } finally {
    submitButton.disabled = false;
  }
});

// ACTIVER OU DÉSACTIVER UN UTILISATEUR
async function toggleUserStatus(userId, isActive) {
  if (!currentUser || currentUser.role !== "admin") return;

  const action = isActive ? "activer" : "désactiver";

  if (!confirm(`Voulez-vous vraiment ${action} ce compte ?`)) {
    return;
  }

  try {
    const response = await apiFetch(
      `/api/users/${userId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          is_active: isActive
        })
      }
    );

    const result = await readApiResponse(response);

    await loadUsers();

    showToast(
      result.message || "Statut modifié avec succès."
    );

  } catch (error) {
    showToast(error.message);
  }
}

// HORLOGE
function updateClock() {
  const clock = document.getElementById("clock");

  if (clock) {
    clock.textContent = new Date().toLocaleTimeString("fr-FR");
  }
}

updateClock();
setInterval(updateClock, 1000);

// VÉRIFICATION DE LA SESSION AU CHARGEMENT
async function checkSession() {
  try {
    const response = await fetch("/api/auth/me", {
      credentials: "same-origin"
    });

    if (!response.ok) {
      showLogin();
      return;
    }

    const data = await response.json();

    showDashboard(
      {
        id: data.id,
        username: data.username,
        role: data.role
      },
      data.csrf_token
    );

  } catch (error) {
    showLogin("Impossible de contacter le serveur.");
    console.error(error);
  }
}

checkSession();