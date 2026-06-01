import * as api from './supabase-client.js';

// -------------------------------------------------------------
// Estado Global da Aplicação
// -------------------------------------------------------------
const state = {
    currentUser: null,       // Usuário do Auth do Supabase
    userProfile: null,       // Perfil do banco (public.profiles)
    departments: [],         // Lista de setores da empresa
    tickets: [],             // Lista de chamados carregados
    allProfiles: [],         // Perfis de usuários (Somente T.I)
    activeView: 'loading',   // 'loading', 'auth', 'pending', 'dashboard'
    activeTab: 'portal', // 'portal', 'my_tickets', 'dept_tickets', 'new_ticket', 'admin_users', 'admin_depts'
    selectedTicket: null,    // Chamado aberto em detalhe no momento
    comments: []             // Comentários do chamado selecionado
};

// Variáveis locais para a Fase 2 e 3
let newTicketFiles = [];
let commentFiles = [];
let newTicketSupportDepts = []; // Setores de apoio selecionados para criação de chamado
const chartInstances = {
    status: null,
    departments: null,
    priorities: null
};
let ticketsSubscription = null;
let commentsSubscription = null;
let supportDeptsSubscription = null;

// -------------------------------------------------------------
// Sons de Alerta de Notificações (Web Audio API)
// -------------------------------------------------------------
let audioCtx = null;

function getAudioContext() {
    if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
            audioCtx = new AudioContextClass();
        }
    }
    return audioCtx;
}

function unlockAudio() {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(err => console.log("Failed to resume audio context:", err));
    }
}

function playNewTicketSound() {
    try {
        const ctx = getAudioContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        
        // Primeiro bipe (D5)
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(587.33, ctx.currentTime);
        gain1.gain.setValueAtTime(0.08, ctx.currentTime);
        gain1.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
        osc1.start(ctx.currentTime);
        osc1.stop(ctx.currentTime + 0.15);
        
        // Segundo bipe (A5)
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
        gain2.gain.setValueAtTime(0, ctx.currentTime);
        gain2.gain.setValueAtTime(0.08, ctx.currentTime + 0.12);
        gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc2.start(ctx.currentTime + 0.12);
        osc2.stop(ctx.currentTime + 0.35);
    } catch (err) {
        console.log("Audio play blocked or unsupported:", err);
    }
}

function playNewMessageSound() {
    try {
        const ctx = getAudioContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(783.99, ctx.currentTime); // G5
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.25);
    } catch (err) {
        console.log("Audio play blocked or unsupported:", err);
    }
}

function showDesktopNotification(title, body, onClick) {
    if (window.Notification && Notification.permission === 'granted') {
        const notif = new Notification(title, {
            body: body,
            icon: 'multcaixa_logo.png'
        });
        if (onClick) {
            notif.onclick = (e) => {
                e.preventDefault();
                onClick();
            };
        }
    }
}

// -------------------------------------------------------------
// Elementos da DOM
// -------------------------------------------------------------
const dom = {
    // Containers de Tela
    loadingScreen: document.getElementById('screen-loading'),
    authScreen: document.getElementById('screen-auth'),
    pendingScreen: document.getElementById('screen-pending'),
    dashboardScreen: document.getElementById('screen-dashboard'),
    
    // Formulários de Autenticação
    loginForm: document.getElementById('login-form'),
    registerForm: document.getElementById('register-form'),
    toggleAuthBtn: document.getElementById('toggle-auth'),
    authCardTitle: document.getElementById('auth-card-title'),
    authCardSubtitle: document.getElementById('auth-card-subtitle'),
    authSubmitBtn: document.getElementById('auth-submit-btn'),
    registerFields: document.getElementById('register-fields'),
    
    // Navbar Superior e Portal Hub
    navbarProfileName: document.getElementById('navbar-profile-name'),
    navbarProfileRole: document.getElementById('navbar-profile-role'),
    navbarProfileDept: document.getElementById('navbar-profile-dept'),
    logoutBtnNavbar: document.getElementById('logout-btn-navbar'),
    themeToggleNavbar: document.getElementById('theme-toggle-navbar'),
    themeToggleFloating: document.getElementById('theme-toggle-floating'),
    btnBackPortal: document.getElementById('btn-back-portal'),
    tabPortal: document.getElementById('tab-content-portal'),
    portalGrid: document.getElementById('portal-grid'),
    portalUserNameDisplay: document.getElementById('portal-user-name-display'),
    
    // Setores de Apoio (Adicionado na Fase 3)
    ticketSupportDeptSelect: document.getElementById('ticket-support-dept-select'),
    ticketSupportDeptsBadges: document.getElementById('ticket-support-depts-badges'),
    modalTicketSupportSection: document.getElementById('modal-ticket-support-section'),
    modalTicketSupportList: document.getElementById('modal-ticket-support-list'),
    modalAddSupportContainer: document.getElementById('modal-add-support-container'),
    modalAddSupportSelect: document.getElementById('modal-add-support-select'),
    
    // Dashboard Header
    tabTitle: document.getElementById('tab-title'),
    tabSubtitle: document.getElementById('tab-subtitle'),
    headerActionContainer: document.getElementById('header-action-container'),
    
    // Conteúdo das Abas
    tabDashboard: document.getElementById('tab-content-dashboard'),
    tabMyTickets: document.getElementById('tab-content-my-tickets'),
    tabDeptTickets: document.getElementById('tab-content-dept-tickets'),
    tabAllTickets: document.getElementById('tab-content-all-tickets'),
    tabNewTicket: document.getElementById('tab-content-new-ticket'),
    tabAdminUsers: document.getElementById('tab-content-admin-users'),
    tabAdminDepts: document.getElementById('tab-content-admin-depts'),
    
    // Contêineres de Listagem
    myTicketsList: document.getElementById('my-tickets-list'),
    deptTicketsList: document.getElementById('dept-tickets-list'),
    allTicketsList: document.getElementById('all-tickets-list'),
    adminUsersList: document.getElementById('admin-users-list'),
    adminDeptsList: document.getElementById('admin-depts-list'),
    
    // Estatísticas
    statsGrid: document.getElementById('stats-grid'),
    statTotal: document.getElementById('stat-total'),
    statOpen: document.getElementById('stat-open'),
    statProgress: document.getElementById('stat-progress'),
    statResolved: document.getElementById('stat-resolved'),
    
    // Formulários
    newTicketForm: document.getElementById('new-ticket-form'),
    ticketTargetDept: document.getElementById('ticket-target-dept'),
    newDeptForm: document.getElementById('new-dept-form'),
    adminCreateUserForm: document.getElementById('admin-create-user-form'),
    adminUserDept: document.getElementById('admin-user-dept'),
    
    // Modal de Detalhes
    ticketModal: document.getElementById('ticket-modal'),
    modalTicketTitle: document.getElementById('modal-ticket-title'),
    modalTicketId: document.getElementById('modal-ticket-id'),
    modalTicketMeta: document.getElementById('modal-ticket-meta'),
    modalTicketDesc: document.getElementById('modal-ticket-desc'),
    modalCommentsList: document.getElementById('modal-comments-list'),
    commentForm: document.getElementById('comment-form'),
    commentInput: document.getElementById('comment-input'),
    
    // Painel de Controle de Chamados
    ticketControlPanel: document.getElementById('ticket-control-panel'),
    controlStatusSelect: document.getElementById('control-status-select'),
    controlAssignSelect: document.getElementById('control-assign-select')
};

// Modos de Autenticação
let authMode = 'login'; // 'login' ou 'register'

// -------------------------------------------------------------
// Inicialização e Gerenciamento de Telas (Roteador)
// -------------------------------------------------------------
window.addEventListener('DOMContentLoaded', initApp);

async function initApp() {
    // Sincronizar tema no carregamento inicial
    const initialTheme = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(initialTheme);

    setupEventListeners();
    
    // Desbloquear contexto de áudio em qualquer interação do usuário
    document.addEventListener('click', unlockAudio, { once: true });
    document.addEventListener('keydown', unlockAudio, { once: true });
    
    // Solicitar permissão para notificações nativas do sistema
    if (window.Notification && Notification.permission === 'default') {
        Notification.requestPermission();
    }
    await checkSession();
}

// Verifica se há sessão ativa e carrega dados iniciais
async function checkSession() {
    showView('loading');
    try {
        const user = await api.getCurrentUser();
        if (user) {
            state.currentUser = user;
            state.userProfile = await api.getUserProfile(user.id);
            
            if (!state.userProfile) {
                // Algo deu errado ao carregar o perfil ou não foi criado
                showToast("Erro ao carregar perfil. Faça login novamente.", true);
                await api.logoutUser();
                showView('auth');
                return;
            }
            
            if (state.userProfile.status === 'pending') {
                showView('pending');
            } else {
                // Carregar setores antes de renderizar painel principal
                state.departments = await api.getDepartments();
                showView('dashboard');
                await loadDashboardData();
                setupRealtimeSubscriptions();
            }
        } else {
            showView('auth');
        }
    } catch (err) {
        console.error(err);
        showToast("Erro ao conectar com o banco de dados.", true);
        showView('auth');
    }
}

// Controla exibição das telas principais
function showView(viewName) {
    state.activeView = viewName;
    
    // Oculta todas
    dom.loadingScreen.style.display = 'none';
    dom.authScreen.style.display = 'none';
    dom.pendingScreen.style.display = 'none';
    dom.dashboardScreen.style.display = 'none';
    
    // Exibe a ativa
    if (viewName === 'loading') {
        dom.loadingScreen.style.display = 'flex';
        document.body.classList.remove('dashboard-active');
    }
    else if (viewName === 'auth') {
        dom.authScreen.style.display = 'flex';
        document.body.classList.remove('dashboard-active');
        resetAuthForm();
    }
    else if (viewName === 'pending') {
        dom.pendingScreen.style.display = 'flex';
        document.body.classList.remove('dashboard-active');
        // Atualiza email exibido na tela de pendência
        document.getElementById('pending-user-email').innerText = state.currentUser.email;
    }
    else if (viewName === 'dashboard') {
        dom.dashboardScreen.style.display = 'flex';
        document.body.classList.add('dashboard-active');
    }
}

// -------------------------------------------------------------
// Gerenciamento das Abas (Tabs) do Dashboard
// -------------------------------------------------------------
function switchTab(tabId) {
    state.activeTab = tabId;
    
    // Ocultar todos os conteúdos das abas
    dom.tabPortal.style.display = 'none';
    dom.tabDashboard.style.display = 'none';
    dom.tabMyTickets.style.display = 'none';
    dom.tabDeptTickets.style.display = 'none';
    dom.tabAllTickets.style.display = 'none';
    dom.tabNewTicket.style.display = 'none';
    dom.tabAdminUsers.style.display = 'none';
    dom.tabAdminDepts.style.display = 'none';
    
    // Configura visibilidade do cabeçalho geral e botão voltar
    const contentHeader = document.getElementById('content-header');
    if (tabId === 'portal') {
        if (contentHeader) contentHeader.style.display = 'none';
        dom.btnBackPortal.style.display = 'none';
        dom.statsGrid.style.display = 'none';
        
        dom.tabPortal.style.display = 'flex';
        renderPortalHub();
        return;
    } else {
        if (contentHeader) contentHeader.style.display = 'flex';
        dom.btnBackPortal.style.display = 'inline-flex';
    }

    // Configura visibilidade do statsGrid
    if (tabId === 'my_tickets' || tabId === 'dept_tickets' || tabId === 'all_tickets') {
        dom.statsGrid.style.display = 'grid';
    } else {
        dom.statsGrid.style.display = 'none';
    }

    // Reset de títulos e ações superiores
    dom.headerActionContainer.innerHTML = '';
    
    // Exibe aba selecionada e configura seus dados específicos
    if (tabId === 'dashboard') {
        if (state.userProfile.role !== 'TI') {
            switchTab('portal');
            return;
        }
        dom.tabDashboard.style.display = 'flex';
        dom.tabTitle.innerText = "Painel de Métricas";
        dom.tabSubtitle.innerText = "Métricas de SLA, volume por setor e status dos chamados da MultCaixa.";
        renderMetricsDashboard();
    }
    else if (tabId === 'my_tickets') {
        dom.tabMyTickets.style.display = 'flex';
        dom.tabTitle.innerText = "Meus Chamados";
        dom.tabSubtitle.innerText = "Acompanhe e interaja com os chamados abertos por você.";
        dom.headerActionContainer.innerHTML = `
            <button class="btn btn-primary" id="btn-header-new-ticket">
                <i class="bi bi-plus-circle"></i> Novo Chamado
            </button>
        `;
        document.getElementById('btn-header-new-ticket').addEventListener('click', () => switchTab('new_ticket'));
        renderTicketsList('my_tickets');
    } 
    else if (tabId === 'dept_tickets') {
        dom.tabDeptTickets.style.display = 'flex';
        const deptName = state.userProfile.departments ? state.userProfile.departments.name : 'Setor Não Definido';
        dom.tabTitle.innerText = `Chamados do Setor: ${deptName}`;
        dom.tabSubtitle.innerText = "Gerencie os chamados direcionados para o seu setor de atuação.";
        renderTicketsList('dept_tickets');
    } 
    else if (tabId === 'all_tickets') {
        dom.tabAllTickets.style.display = 'flex';
        dom.tabTitle.innerText = "Todos os Chamados";
        dom.tabSubtitle.innerText = "Painel administrativo de controle de todas as solicitações da empresa.";
        renderTicketsList('all_tickets');
    }
    else if (tabId === 'new_ticket') {
        dom.tabNewTicket.style.display = 'flex';
        dom.tabTitle.innerText = "Abrir Novo Chamado";
        dom.tabSubtitle.innerText = "Descreva a solicitação de forma clara para o setor de destino.";
        populateTargetDepartments();
    } 
    else if (tabId === 'admin_users') {
        dom.tabAdminUsers.style.display = 'flex';
        dom.tabTitle.innerText = "Gerenciamento de Usuários";
        dom.tabSubtitle.innerText = "Aprove novos colaboradores e atribua seus respectivos setores e permissões de TI.";
        loadAdminUsers();
    } 
    else if (tabId === 'admin_depts') {
        dom.tabAdminDepts.style.display = 'flex';
        dom.tabTitle.innerText = "Gerenciamento de Setores";
        dom.tabSubtitle.innerText = "Cadastre e edite os setores/departamentos da empresa.";
        renderAdminDepts();
    }
}

// Renderiza a central de blocos (Portal Hub) dinamicamente com base nas permissões
function renderPortalHub() {
    dom.navbarProfileName.innerText = state.userProfile.name;
    dom.navbarProfileRole.innerText = state.userProfile.role;
    dom.navbarProfileDept.innerText = state.userProfile.departments ? state.userProfile.departments.name : 'Aguardando Setor';
    
    dom.portalUserNameDisplay.innerText = state.userProfile.name;

    let gridHtml = '';

    // Meus Chamados (Todos)
    gridHtml += `
        <div class="portal-card" data-tab="my_tickets">
            <div class="portal-card-icon"><i class="bi bi-ticket-detailed"></i></div>
            <h3 class="portal-card-title">Meus Chamados</h3>
            <p class="portal-card-desc">Acompanhe e interaja com os chamados abertos por você.</p>
        </div>
    `;

    // Abrir Novo Chamado (Todos)
    gridHtml += `
        <div class="portal-card" data-tab="new_ticket">
            <div class="portal-card-icon"><i class="bi bi-plus-circle"></i></div>
            <h3 class="portal-card-title">Abrir Chamado</h3>
            <p class="portal-card-desc">Descreva a solicitação de forma clara para o setor de destino.</p>
        </div>
    `;

    // Chamados do Setor (Se o usuário tiver um setor atribuído)
    if (state.userProfile.department_id) {
        const deptName = state.userProfile.departments ? state.userProfile.departments.name : 'Setor';
        gridHtml += `
            <div class="portal-card" data-tab="dept_tickets">
                <div class="portal-card-icon"><i class="bi bi-briefcase"></i></div>
                <h3 class="portal-card-title">Setor: ${escapeHTML(deptName)}</h3>
                <p class="portal-card-desc">Gerencie chamados direcionados para o seu setor de atuação.</p>
            </div>
        `;
    }

    // Se for TI, exibe as opções de administração
    if (state.userProfile.role === 'TI') {
        // Painel de Métricas (Dashboard)
        gridHtml += `
            <div class="portal-card" data-tab="dashboard">
                <div class="portal-card-icon"><i class="bi bi-graph-up-arrow"></i></div>
                <h3 class="portal-card-title">Painel de Métricas</h3>
                <p class="portal-card-desc">Acompanhe métricas de SLA e volumes de chamados.</p>
            </div>
        `;

        // Todos os Chamados (Monitoramento)
        gridHtml += `
            <div class="portal-card" data-tab="all_tickets">
                <div class="portal-card-icon"><i class="bi bi-collection"></i></div>
                <h3 class="portal-card-title">Todos os Chamados</h3>
                <p class="portal-card-desc">Controle total de todos os chamados abertos no sistema.</p>
            </div>
        `;

        // Gerenciar Usuários
        gridHtml += `
            <div class="portal-card" data-tab="admin_users">
                <div class="portal-card-icon"><i class="bi bi-people"></i></div>
                <h3 class="portal-card-title">Gerenciar Usuários</h3>
                <p class="portal-card-desc">Aprove novos colaboradores e defina seus setores/cargos.</p>
            </div>
        `;

        // Gerenciar Setores
        gridHtml += `
            <div class="portal-card" data-tab="admin_depts">
                <div class="portal-card-icon"><i class="bi bi-layers"></i></div>
                <h3 class="portal-card-title">Gerenciar Setores</h3>
                <p class="portal-card-desc">Cadastre e gerencie os setores da empresa.</p>
            </div>
        `;
    }

    dom.portalGrid.innerHTML = gridHtml;

    // Adiciona cliques para alternar abas
    dom.portalGrid.querySelectorAll('.portal-card').forEach(card => {
        card.addEventListener('click', () => {
            switchTab(card.dataset.tab);
        });
    });
}

// -------------------------------------------------------------
// Carregamento e Processamento de Dados (Fluxo Principal)
// -------------------------------------------------------------
async function loadDashboardData() {
    renderPortalHub();
    
    // Mostra loading nas listas
    dom.myTicketsList.innerHTML = '<div class="spinner-container"><div class="spinner"></div></div>';
    dom.deptTicketsList.innerHTML = '<div class="spinner-container"><div class="spinner"></div></div>';
    
    try {
        // Carrega chamados da base
        state.tickets = await api.getTickets(state.userProfile);
        
        renderStats();
        switchTab(state.activeTab);
    } catch (err) {
        console.error(err);
        showToast("Erro ao carregar chamados.", true);
    }
}

// Renderiza os Cards de Estatísticas rápidos
function renderStats() {
    // O T.I vê dados globais. Usuários comuns veem baseados nas permissões RLS.
    const relevantTickets = state.tickets;
    
    const total = relevantTickets.length;
    const open = relevantTickets.filter(t => t.status === 'open').length;
    const progress = relevantTickets.filter(t => t.status === 'in_progress').length;
    const resolved = relevantTickets.filter(t => t.status === 'resolved').length;
    
    dom.statTotal.innerText = total;
    dom.statOpen.innerText = open;
    dom.statProgress.innerText = progress;
    dom.statResolved.innerText = resolved;
}

// Renderiza a listagem de chamados na aba correspondente
function renderTicketsList(tabId) {
    let listElement = dom.myTicketsList;
    if (tabId === 'dept_tickets') listElement = dom.deptTicketsList;
    else if (tabId === 'all_tickets') listElement = dom.allTicketsList;

    let filtered = [];

    if (tabId === 'my_tickets') {
        // Filtra chamados criados por mim
        filtered = state.tickets.filter(t => t.created_by === state.userProfile.id);
    } else if (tabId === 'dept_tickets') {
        // Filtra chamados direcionados para o meu setor ou onde o meu setor é apoio
        filtered = state.tickets.filter(t => 
            t.target_department_id === state.userProfile.department_id ||
            (t.support_departments && t.support_departments.some(sd => sd.department_id === state.userProfile.department_id))
        );
    } else if (tabId === 'all_tickets') {
        // Todos os chamados (exclusivo para T.I)
        filtered = state.tickets;
    }

    // Aplica filtros extras da barra de pesquisa (Status / Prioridade)
    const filterPrefix = tabId === 'my_tickets' ? 'my' : (tabId === 'dept_tickets' ? 'dept' : 'all');
    const statusFilter = document.getElementById(`${filterPrefix}-filter-status`).value;
    const priorityFilter = document.getElementById(`${filterPrefix}-filter-priority`).value;
    
    if (statusFilter !== 'all') {
        filtered = filtered.filter(t => t.status === statusFilter);
    }
    if (priorityFilter !== 'all') {
        filtered = filtered.filter(t => t.priority === priorityFilter);
    }

    if (filtered.length === 0) {
        listElement.innerHTML = `
            <div style="text-align: center; padding: 48px; border: 1px dashed var(--border-color); border-radius: var(--radius-md); background: white;">
                <p style="color: var(--text-muted); font-size: 15px;">Nenhum chamado encontrado para os filtros selecionados.</p>
            </div>
        `;
        return;
    }

    listElement.innerHTML = filtered.map(t => {
        const dateStr = new Date(t.created_at).toLocaleDateString('pt-BR', {
            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });
        
        const priorityLabel = { low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente' }[t.priority];
        const statusLabel = { open: 'Aberto', in_progress: 'Em Atendimento', resolved: 'Resolvido', closed: 'Fechado' }[t.status];
        const targetDeptName = t.target_department ? t.target_department.name : 'Sem Setor';
        const assigneeName = t.assignee ? t.assignee.name : 'Não atribuído';
        const creatorName = t.creator ? t.creator.name : 'N/A';

        // Calcular se o chamado possui mensagens não lidas
        const lastViewedStr = localStorage.getItem(`ticket_last_viewed_${t.id}_${state.userProfile.id}`);
        const lastViewed = lastViewedStr ? new Date(lastViewedStr) : null;
        const hasUnread = (t.comments || []).some(c => {
            if (c.user_id === state.userProfile.id) return false;
            return !lastViewed || new Date(c.created_at) > lastViewed;
        });

        return `
            <div class="ticket-card priority-${t.priority} animate-fade" data-ticket-id="${t.id}">
                <div class="ticket-card-main-content">
                    <div class="ticket-card-header">
                        <h3 class="ticket-card-title">${escapeHTML(t.title)}</h3>
                        <div class="ticket-card-badges">
                            ${hasUnread ? `<span class="badge badge-unread" style="background: #ef4444; color: white; display: inline-flex; align-items: center; gap: 4px; font-weight: bold; border-radius: 4px; padding: 4px 8px; font-size: 11px;"><i class="bi bi-chat-dots-fill"></i> Nova Mensagem</span>` : ''}
                            ${getSLABadge(t)}
                            <span class="badge badge-priority-${t.priority}">${priorityLabel}</span>
                            <span class="badge badge-status-${t.status}">${statusLabel}</span>
                        </div>
                    </div>
                    <div class="ticket-card-meta">
                        <span class="meta-item"><i class="bi bi-calendar3"></i> ${dateStr}</span>
                        <span class="meta-item"><i class="bi bi-person"></i> De: ${escapeHTML(creatorName)}</span>
                        <span class="meta-item"><i class="bi bi-arrow-right-short"></i> Para: ${escapeHTML(targetDeptName)}</span>
                        <span class="meta-item"><i class="bi bi-person-check"></i> Atendente: ${escapeHTML(assigneeName)}</span>
                    </div>
                </div>
                <div class="ticket-card-action">
                    <i class="bi bi-chevron-right"></i>
                </div>
            </div>
        `;
    }).join('');

    // Adiciona cliques para abrir detalhes do chamado
    listElement.querySelectorAll('.ticket-card').forEach(card => {
        card.addEventListener('click', () => {
            openTicketDetails(card.dataset.ticketId);
        });
    });
}

// -------------------------------------------------------------
// Detalhes e Interações do Chamado (Modal)
// -------------------------------------------------------------
async function openTicketDetails(ticketId) {
    // Marcar como lido e atualizar listagem para limpar notificação de novas mensagens
    if (state.userProfile) {
        localStorage.setItem(`ticket_last_viewed_${ticketId}_${state.userProfile.id}`, new Date().toISOString());
        renderTicketsList(state.activeTab);
    }

    dom.ticketModal.style.display = 'flex';
    dom.modalCommentsList.innerHTML = '<div class="spinner-container"><div class="spinner"></div></div>';
    
    // Busca chamado local no estado
    const ticket = state.tickets.find(t => t.id === ticketId);
    if (!ticket) return;
    
    state.selectedTicket = ticket;
    
    // Preenche informações básicas no modal
    dom.modalTicketTitle.innerText = ticket.title;
    dom.modalTicketId.innerText = `Chamado #${ticket.id.substring(0, 8)}`;
    
    const dateStr = new Date(ticket.created_at).toLocaleDateString('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    const creatorName = ticket.creator ? ticket.creator.name : 'N/A';
    const targetDeptName = ticket.target_department ? ticket.target_department.name : 'Sem Setor';

    dom.modalTicketMeta.innerHTML = `
        <span class="meta-item"><i class="bi bi-calendar3"></i> Criado em: ${dateStr}</span>
        <span class="meta-item"><i class="bi bi-person"></i> Por: ${escapeHTML(creatorName)}</span>
        <span class="meta-item"><i class="bi bi-arrow-right-short"></i> Setor: ${escapeHTML(targetDeptName)}</span>
        ${getSLABadge(ticket)}
    `;
    
    dom.modalTicketDesc.innerText = ticket.description;
    
    // Renderiza setores de apoio
    renderModalSupportDepts(ticket);
    
    // Carrega anexos do chamado do storage
    await loadTicketAttachments(ticket.id);
    
    // Configura o painel de alteração de status/atribuído
    setupControlPanel(ticket);
    
    // Carrega os comentários do banco
    await loadTicketComments(ticket.id);
}

// Renderiza os setores de apoio do chamado no modal de detalhes e gerencia quem pode adicionar/remover
function renderModalSupportDepts(ticket) {
    if (!dom.modalTicketSupportSection || !dom.modalTicketSupportList) return;

    const supportDepts = ticket.support_departments || [];
    
    // Decidir se o usuário atual é autorizado a gerenciar apoios
    const isTI = state.userProfile.role === 'TI';
    const isCreator = state.userProfile.id === ticket.created_by;
    const isTargetDept = state.userProfile.department_id === ticket.target_department_id;
    const isAssignee = state.userProfile.id === ticket.assigned_to;
    const myDeptId = state.userProfile.department_id;

    const canManage = isTI || isCreator || isTargetDept || isAssignee;

    if (supportDepts.length === 0 && !canManage) {
        dom.modalTicketSupportSection.style.display = 'none';
        return;
    }

    dom.modalTicketSupportSection.style.display = 'flex';
    
    // Renderiza a lista de badges
    if (supportDepts.length === 0) {
        dom.modalTicketSupportList.innerHTML = `<span style="font-size: 13px; color: var(--text-muted);">Nenhum setor de apoio.</span>`;
    } else {
        dom.modalTicketSupportList.innerHTML = supportDepts.map(sd => {
            const deptId = sd.department_id;
            const deptName = sd.department ? sd.department.name : 'Setor';
            
            // Um setor pode ser removido se o usuário:
            // 1. Tem permissões gerenciais (TI, criador, setor destino, atendente)
            // 2. É membro do próprio setor de apoio adicionado (ele pode sair do chamado!)
            const canRemove = canManage || (myDeptId === deptId);

            return `
                <span class="badge badge-sla badge-sla-normal" style="padding: 6px 12px; font-size: 12px; display: inline-flex; align-items: center; gap: 6px; border-radius: 20px;">
                    ${escapeHTML(deptName)}
                    ${canRemove ? `<i class="bi bi-x-circle-fill btn-remove-support-modal" data-dept-id="${deptId}" style="cursor: pointer; font-size: 14px; color: var(--primary);" title="${myDeptId === deptId ? 'Sair do chamado' : 'Remover setor de apoio'}"></i>` : ''}
                </span>
            `;
        }).join('');

        // Configura cliques de remoção
        dom.modalTicketSupportList.querySelectorAll('.btn-remove-support-modal').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const deptId = btn.dataset.deptId;
                const dept = state.departments.find(d => d.id === deptId);
                const name = dept ? dept.name : 'este setor';
                
                if (confirm(`Tem certeza que deseja remover o apoio do setor "${name}" para este chamado?`)) {
                    try {
                        await api.removeTicketSupportDepartment(ticket.id, deptId);
                        showToast(`Apoio do setor "${name}" removido com sucesso!`, false);
                        // Atualiza estado local de chamados
                        state.tickets = await api.getTickets(state.userProfile);
                        const updated = state.tickets.find(t => t.id === ticket.id);
                        if (updated) {
                            state.selectedTicket = updated;
                            renderModalSupportDepts(updated);
                        }
                    } catch (err) {
                        console.error(err);
                        showToast("Erro ao remover setor de apoio.", true);
                    }
                }
            });
        });
    }

    // Configura o dropdown para adicionar novos setores
    if (canManage) {
        dom.modalAddSupportContainer.style.display = 'flex';
        dom.modalAddSupportSelect.innerHTML = '<option value="" disabled selected>+ Adicionar setor de apoio...</option>';
        
        state.departments.forEach(d => {
            // Exclui setor destino e os já vinculados como apoio
            const isAlreadySupport = supportDepts.some(sd => sd.department_id === d.id);
            if (d.id !== ticket.target_department_id && !isAlreadySupport) {
                const option = document.createElement('option');
                option.value = d.id;
                option.text = d.name;
                dom.modalAddSupportSelect.appendChild(option);
            }
        });
        
        // Remove event listeners antigos clonando o select
        const newSelect = dom.modalAddSupportSelect.cloneNode(true);
        dom.modalAddSupportSelect.parentNode.replaceChild(newSelect, dom.modalAddSupportSelect);
        dom.modalAddSupportSelect = newSelect;

        dom.modalAddSupportSelect.addEventListener('change', async () => {
            const selectedDeptId = dom.modalAddSupportSelect.value;
            if (!selectedDeptId) return;

            const dept = state.departments.find(d => d.id === selectedDeptId);
            const name = dept ? dept.name : 'Setor';

            try {
                await api.addTicketSupportDepartment(ticket.id, selectedDeptId);
                showToast(`Setor "${name}" adicionado como apoio!`, false);
                
                // Atualiza estado local de chamados
                state.tickets = await api.getTickets(state.userProfile);
                const updated = state.tickets.find(t => t.id === ticket.id);
                if (updated) {
                    state.selectedTicket = updated;
                    renderModalSupportDepts(updated);
                }
            } catch (err) {
                console.error(err);
                showToast("Erro ao adicionar setor de apoio.", true);
            }
        });
    } else {
        dom.modalAddSupportContainer.style.display = 'none';
    }
}

// Define quem pode ver e alterar status/atendimento de um chamado no painel lateral
function setupControlPanel(ticket) {
    const isTI = state.userProfile.role === 'TI';
    const isTargetDept = state.userProfile.department_id === ticket.target_department_id;
    const isCreator = state.userProfile.id === ticket.created_by;

    // Controlar visibilidade do botão de excluir chamado para TI
    const adminActions = document.getElementById('control-admin-actions');
    if (adminActions) {
        adminActions.style.display = isTI ? 'flex' : 'none';
    }

    // Apenas T.I, membros do setor destino ou o próprio criador podem interagir com status
    if (isTI || isTargetDept || isCreator) {
        dom.ticketControlPanel.style.display = 'block';
        dom.controlStatusSelect.value = ticket.status;
        
        // Criadores que não são do setor destino ou TI podem apenas fechar ou reabrir seus próprios chamados
        if (isCreator && !isTI && !isTargetDept) {
            dom.controlStatusSelect.innerHTML = `
                <option value="open" ${ticket.status === 'open' ? 'selected' : ''}>Aberto / Reaberto</option>
                <option value="closed" ${ticket.status === 'closed' ? 'selected' : ''}>Fechado (Resolvido)</option>
            `;
            dom.controlAssignSelect.disabled = true;
        } else {
            // TI ou membros do setor destino podem fazer transições completas
            dom.controlStatusSelect.innerHTML = `
                <option value="open">Aberto</option>
                <option value="in_progress">Em Atendimento</option>
                <option value="resolved">Resolvido</option>
                <option value="closed">Fechado</option>
            `;
            dom.controlStatusSelect.value = ticket.status;
            dom.controlAssignSelect.disabled = false;
        }

        // Popular lista de técnicos no select do atendente (TI ou membros do setor)
        populateAssigneesSelect(ticket);
    } else {
        // Se o usuário não tem relação com o chamado, oculta o painel de alterações
        dom.ticketControlPanel.style.display = 'none';
    }
}

// Preenche lista de técnicos para atribuição do chamado
async function populateAssigneesSelect(ticket) {
    dom.controlAssignSelect.innerHTML = '<option value="">Não atribuído</option>';
    try {
        // Se for TI, carrega todos os TI do sistema.
        // Se for do setor de destino, carrega membros daquele setor.
        // Para simplificar e manter a segurança, trazemos os perfis já carregados ou fazemos busca.
        let technicians = [];
        if (state.allProfiles.length === 0 && state.userProfile.role === 'TI') {
            state.allProfiles = await api.getAllProfiles();
        }
        
        // Filtra possíveis atendentes: Usuários do mesmo setor que estão aprovados ou qualquer TI
        const profilesList = state.allProfiles.length > 0 ? state.allProfiles : [state.userProfile];
        technicians = profilesList.filter(p => 
            p.status === 'approved' && 
            (p.department_id === ticket.target_department_id || p.role === 'TI')
        );

        // Se a lista estiver vazia (porque o usuário logado não é TI e não carregou todos), 
        // adiciona pelo menos o usuário atual e o atual atendente se houver para não quebrar o layout
        if (technicians.length === 0) {
            technicians.push(state.userProfile);
            if (ticket.assignee && ticket.assigned_to !== state.userProfile.id) {
                technicians.push({ id: ticket.assigned_to, name: ticket.assignee.name });
            }
        }

        // Evita duplicados
        const uniqueTechs = Array.from(new Map(technicians.map(item => [item.id, item])).values());

        uniqueTechs.forEach(t => {
            const option = document.createElement('option');
            option.value = t.id;
            option.text = t.name;
            if (ticket.assigned_to === t.id) option.selected = true;
            dom.controlAssignSelect.appendChild(option);
        });
    } catch (err) {
        console.error("Erro ao carregar técnicos para atribuição:", err);
    }
}

// Atualizações de status e atribuição realizadas no Painel Lateral
async function handleTicketUpdate() {
    if (!state.selectedTicket) return;
    
    const newStatus = dom.controlStatusSelect.value;
    const newAssignee = dom.controlAssignSelect.value || null;

    try {
        const updated = await api.updateTicket(state.selectedTicket.id, {
            status: newStatus,
            assigned_to: newAssignee
        });
        
        showToast("Chamado atualizado com sucesso!", false);
        
        // Atualiza chamado no estado local e recarrega views
        await loadDashboardData();
        
        // Atualiza referência do selecionado e reconstrói painel
        state.selectedTicket = state.tickets.find(t => t.id === state.selectedTicket.id);
        setupControlPanel(state.selectedTicket);
    } catch (err) {
        console.error(err);
        showToast("Você não possui permissão para alterar este chamado.", true);
        // Volta valores anteriores
        dom.controlStatusSelect.value = state.selectedTicket.status;
        dom.controlAssignSelect.value = state.selectedTicket.assigned_to || "";
    }
}

// Excluir chamado permanentemente (Somente T.I)
async function handleDeleteTicket() {
    if (!state.selectedTicket) return;

    const ticketId = state.selectedTicket.id;
    const ticketTitle = state.selectedTicket.title;

    if (confirm(`Tem certeza que deseja EXCLUIR permanentemente o chamado "${ticketTitle}"?\nEsta ação não poderá ser desfeita e removerá todas as mensagens e anexos.`)) {
        const deleteBtn = document.getElementById('btn-delete-ticket');
        const originalHtml = deleteBtn ? deleteBtn.innerHTML : '';
        
        if (deleteBtn) {
            deleteBtn.disabled = true;
            deleteBtn.innerHTML = '<div class="spinner" style="width:14px; height:14px; border-top-color:white; vertical-align:middle;"></div> Excluindo...';
        }

        try {
            await api.deleteTicket(ticketId);
            showToast(`Chamado "${ticketTitle}" excluído com sucesso!`, false);
            
            // Fechar o modal
            dom.ticketModal.style.display = 'none';
            state.selectedTicket = null;
            
            // Recarregar os dados do dashboard
            await loadDashboardData();
        } catch (err) {
            console.error(err);
            showToast("Erro ao excluir chamado.", true);
            if (deleteBtn) {
                deleteBtn.disabled = false;
                deleteBtn.innerHTML = originalHtml;
            }
        }
    }
}

// Comentários do Chamado
async function loadTicketComments(ticketId) {
    try {
        state.comments = await api.getTicketComments(ticketId);
        renderCommentsList();
    } catch (err) {
        console.error(err);
        dom.modalCommentsList.innerHTML = '<p style="color: var(--text-danger); font-size:14px;">Erro ao carregar histórico de conversas.</p>';
    }
}

function renderCommentsList() {
    if (state.comments.length === 0) {
        dom.modalCommentsList.innerHTML = `
            <p style="color: var(--text-muted); font-size: 14px; text-align: center; padding: 16px 0;">Nenhuma mensagem registrada. Envie uma mensagem abaixo para iniciar a comunicação.</p>
        `;
        return;
    }

    dom.modalCommentsList.innerHTML = state.comments.map(c => {
        const isSelf = c.user_id === state.userProfile.id;
        const dateStr = new Date(c.created_at).toLocaleDateString('pt-BR', {
            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
        });
        const authorName = c.profile ? c.profile.name : 'N/A';
        
        // Define rótulo de cargo ou setor
        let deptLabel = '';
        if (c.profile) {
            if (c.profile.role === 'TI') {
                deptLabel = ' (T.I)';
            } else if (c.profile.departments) {
                deptLabel = ` (${c.profile.departments.name})`;
            }
        }

        // Detectar anexo
        const attachmentMatch = c.content.match(/^\[ATTACHMENT:([^\]]+)\](.*)/);
        let textContent = c.content;
        let attachmentHtml = '';

        if (attachmentMatch) {
            const fileName = attachmentMatch[1];
            const commentText = attachmentMatch[2].trim();
            textContent = commentText;

            const displayName = fileName.substring(14) || fileName;
            const isImage = /\.(gif|jpe?g|tiff?|png|webp|bmp)$/i.test(fileName);
            const icon = isImage ? 'bi-image' : 'bi-file-earmark-text';

            attachmentHtml = `
                <div class="comment-attachment-preview" style="margin-top: 8px;">
                    <a href="#" class="btn-view-attachment attachment-link" data-file-name="${escapeHTML(fileName)}" style="display: inline-flex; align-items: center; gap: 6px; background: #ffffff; border: 1px solid var(--border-color); padding: 6px 12px; border-radius: var(--radius-sm); font-size: 12px; font-weight: 600; text-decoration: none;">
                        <i class="bi ${icon}" style="color: var(--primary);"></i>
                        <span>${escapeHTML(displayName)}</span>
                    </a>
                </div>
            `;
        }

        return `
            <div class="comment-bubble ${isSelf ? 'is-self' : ''} animate-fade">
                <div class="comment-meta">
                    <span class="comment-author">${escapeHTML(authorName)}${deptLabel}</span>
                    <span>${dateStr}</span>
                </div>
                <div class="comment-text">
                    ${escapeHTML(textContent)}
                    ${attachmentHtml}
                </div>
            </div>
        `;
    }).join('');
    
    // Rola conversa para o final
    dom.modalCommentsList.scrollTop = dom.modalCommentsList.scrollHeight;
}

// -------------------------------------------------------------
// Abertura de Novo Chamado
// -------------------------------------------------------------
function populateTargetDepartments() {
    dom.ticketTargetDept.innerHTML = '<option value="" disabled selected>Selecione o setor de destino...</option>';
    
    state.departments.forEach(d => {
        const option = document.createElement('option');
        option.value = d.id;
        option.innerText = d.name;
        dom.ticketTargetDept.appendChild(option);
    });

    // Inicializar setores de apoio
    newTicketSupportDepts = [];
    renderNewTicketSupportBadges();
    populateSupportDepartmentsDropdown();
}

// Popula o dropdown de setores de apoio excluindo o setor principal selecionado e os já escolhidos
function populateSupportDepartmentsDropdown() {
    if (!dom.ticketSupportDeptSelect) return;
    
    dom.ticketSupportDeptSelect.innerHTML = '<option value="" disabled selected>Adicionar setor de apoio...</option>';
    
    const targetDeptId = dom.ticketTargetDept.value;
    
    state.departments.forEach(d => {
        if (d.id !== targetDeptId && !newTicketSupportDepts.includes(d.id)) {
            const option = document.createElement('option');
            option.value = d.id;
            option.innerText = d.name;
            dom.ticketSupportDeptSelect.appendChild(option);
        }
    });
}

// Renderiza os badges dos setores de apoio selecionados na abertura
function renderNewTicketSupportBadges() {
    if (!dom.ticketSupportDeptsBadges) return;
    
    if (newTicketSupportDepts.length === 0) {
        dom.ticketSupportDeptsBadges.innerHTML = '';
        return;
    }
    
    dom.ticketSupportDeptsBadges.innerHTML = newTicketSupportDepts.map(id => {
        const dept = state.departments.find(d => d.id === id);
        const name = dept ? dept.name : 'Setor';
        return `
            <span class="badge badge-sla badge-sla-normal" style="padding: 6px 12px; font-size: 12px; display: inline-flex; align-items: center; gap: 6px; border-radius: 20px;">
                ${escapeHTML(name)}
                <i class="bi bi-x-circle-fill btn-remove-support-new" data-id="${id}" style="cursor: pointer; font-size: 14px; color: var(--primary);"></i>
            </span>
        `;
    }).join('');
    
    // Vincula eventos de clique para remover
    dom.ticketSupportDeptsBadges.querySelectorAll('.btn-remove-support-new').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = btn.dataset.id;
            newTicketSupportDepts = newTicketSupportDepts.filter(deptId => deptId !== id);
            renderNewTicketSupportBadges();
            populateSupportDepartmentsDropdown();
        });
    });
}

async function handleCreateTicket(e) {
    e.preventDefault();
    
    const title = document.getElementById('ticket-title').value.trim();
    const description = document.getElementById('ticket-description').value.trim();
    const priority = document.getElementById('ticket-priority').value;
    const targetDeptId = dom.ticketTargetDept.value;

    if (!title || !description || !targetDeptId) {
        showToast("Preencha todos os campos obrigatórios.", true);
        return;
    }

    const submitBtn = dom.newTicketForm.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;
    submitBtn.innerHTML = '<div class="spinner" style="width:16px; height:16px;"></div> Abrindo...';
    submitBtn.disabled = true;

    try {
        // 1. Criar chamado
        const ticket = await api.createTicket(title, description, priority, targetDeptId, state.userProfile.id);
        
        // 2. Enviar setores de apoio se houver (Fase 3)
        if (newTicketSupportDepts.length > 0) {
            submitBtn.innerHTML = '<div class="spinner" style="width:16px; height:16px;"></div> Configurando apoio...';
            for (const deptId of newTicketSupportDepts) {
                await api.addTicketSupportDepartment(ticket.id, deptId);
            }
        }
        
        // 3. Enviar anexos se houver
        if (newTicketFiles.length > 0) {
            submitBtn.innerHTML = '<div class="spinner" style="width:16px; height:16px;"></div> Enviando anexos...';
            for (const file of newTicketFiles) {
                await api.uploadAttachment(ticket.id, file);
            }
        }

        showToast("Chamado aberto com sucesso!", false);
        dom.newTicketForm.reset();
        newTicketFiles = []; // Limpar anexos
        newTicketSupportDepts = []; // Limpar setores de apoio
        const previewList = document.getElementById('ticket-file-preview-list');
        if (previewList) previewList.innerHTML = '';
        const supportBadges = document.getElementById('ticket-support-depts-badges');
        if (supportBadges) supportBadges.innerHTML = '';
        const fileInput = document.getElementById('ticket-file-input');
        if (fileInput) fileInput.value = '';

        // Recarrega chamados e envia para listagem "Meus Chamados" (ou dashboard para TI, mas my_tickets para colaborador)
        await loadDashboardData();
        state.activeTab = 'my_tickets';
        switchTab('my_tickets');
    } catch (err) {
        console.error(err);
        showToast("Falha ao abrir chamado. Tente novamente.", true);
    } finally {
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
    }
}

// -------------------------------------------------------------
// Painel Administrativo de Usuários (Somente T.I)
// -------------------------------------------------------------
function populateAdminUserDeptSelect() {
    if (!dom.adminUserDept) return;
    dom.adminUserDept.innerHTML = '<option value="" disabled selected>Selecione o setor...</option>';
    state.departments.forEach(d => {
        const option = document.createElement('option');
        option.value = d.id;
        option.innerText = d.name;
        dom.adminUserDept.appendChild(option);
    });
}

async function loadAdminUsers() {
    dom.adminUsersList.innerHTML = '<tr><td colspan="5" style="text-align:center;"><div class="spinner"></div></td></tr>';
    try {
        populateAdminUserDeptSelect();
        state.allProfiles = await api.getAllProfiles();
        renderAdminUsers();
    } catch (err) {
        console.error(err);
        showToast("Erro ao carregar usuários da empresa.", true);
    }
}

async function handleAdminCreateUser(e) {
    e.preventDefault();
    
    const name = document.getElementById('admin-user-name').value.trim();
    const email = document.getElementById('admin-user-email').value.trim();
    const password = document.getElementById('admin-user-password').value;
    const role = document.getElementById('admin-user-role').value;
    const deptId = dom.adminUserDept.value;

    if (!name || !email || !password || !role || !deptId) {
        showToast("Preencha todos os campos obrigatórios.", true);
        return;
    }

    const submitBtn = dom.adminCreateUserForm.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;
    submitBtn.innerHTML = '<div class="spinner" style="width:14px; height:14px; border-top-color:white;"></div>';
    submitBtn.disabled = true;

    try {
        await api.adminCreateUser(email, password, name, role, deptId);
        showToast(`Colaborador ${name} cadastrado com sucesso!`, false);
        dom.adminCreateUserForm.reset();
        await loadAdminUsers();
    } catch (err) {
        console.error(err);
        showToast("Erro ao criar usuário: " + err.message, true);
    } finally {
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
    }
}

function renderAdminUsers() {
    if (state.allProfiles.length === 0) {
        dom.adminUsersList.innerHTML = '<tr><td colspan="5" style="text-align:center;">Nenhum usuário cadastrado.</td></tr>';
        return;
    }

    dom.adminUsersList.innerHTML = state.allProfiles.map(p => {
        const isSelf = p.id === state.userProfile.id;
        const statusText = p.status === 'approved' ? '<span class="text-success" style="font-weight:600;">Aprovado</span>' : '<span class="text-danger" style="font-weight:600;">Pendente</span>';
        
        // Gera opções de setores
        const deptOptions = state.departments.map(d => `
            <option value="${d.id}" ${p.department_id === d.id ? 'selected' : ''}>${escapeHTML(d.name)}</option>
        `).join('');

        // Se for o próprio TI logado, desabilita ações de alterar a si mesmo para segurança
        const disabledAttr = isSelf ? 'disabled' : '';

        return `
            <tr>
                <td>
                    <input type="text" class="form-control input-user-name" value="${escapeHTML(p.name)}" ${disabledAttr} style="height:34px; font-weight:600; color:#001c57; border:none; background:transparent; padding:0 8px; width: 100%; max-width: 250px; font-size:14px;" placeholder="Nome do usuário">
                    <div style="font-size:12px; color:var(--text-muted); margin-left: 8px;">${escapeHTML(p.email)}</div>
                </td>
                <td>
                    <select class="filter-select select-user-role" data-user-id="${p.id}" ${disabledAttr} style="height:34px;">
                        <option value="colaborador" ${p.role === 'colaborador' ? 'selected' : ''}>Colaborador</option>
                        <option value="TI" ${p.role === 'TI' ? 'selected' : ''}>T.I (Admin)</option>
                    </select>
                </td>
                <td>
                    <select class="filter-select select-user-dept" data-user-id="${p.id}" ${disabledAttr} style="height:34px; width: 100%; max-width: 200px;">
                        <option value="" ${!p.department_id ? 'selected' : ''}>Sem Setor / Pendente</option>
                        ${deptOptions}
                    </select>
                </td>
                <td>${statusText}</td>
                <td>
                    <div style="display:flex; gap: 8px; align-items: center;">
                        ${p.status === 'pending' ? `
                            <button class="btn btn-secondary btn-approve-user" data-user-id="${p.id}" style="height:34px; padding:0 12px; font-size:12px;">Aprovar</button>
                        ` : ''}
                        ${!isSelf ? `
                            <button class="btn btn-primary btn-save-user" data-user-id="${p.id}" style="height:34px; padding:0 12px; font-size:12px; background:var(--primary-light); color:var(--primary);" title="Salvar Alterações">Salvar</button>
                            <button class="btn btn-danger btn-delete-user" data-user-id="${p.id}" style="height:34px; padding:0 10px; font-size:12px; display:inline-flex; align-items:center; justify-content:center;" title="Excluir Colaborador"><i class="bi bi-trash"></i></button>
                        ` : '<span style="font-size:12px; color:var(--text-muted); padding-left:8px;">Você</span>'}
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    // Eventos nos botões e selects gerados
    dom.adminUsersList.querySelectorAll('.btn-approve-user').forEach(btn => {
        btn.addEventListener('click', async () => {
            const userId = btn.dataset.userId;
            const row = btn.closest('tr');
            const deptId = row.querySelector('.select-user-dept').value;
            const role = row.querySelector('.select-user-role').value;
            const name = row.querySelector('.input-user-name').value.trim();

            if (!name) {
                showToast("O nome do usuário não pode estar em branco!", true);
                return;
            }

            if (!deptId) {
                showToast("Para aprovar o usuário, selecione um setor!", true);
                return;
            }

            btn.disabled = true;
            try {
                await api.updateProfile(userId, {
                    name: name,
                    status: 'approved',
                    department_id: deptId,
                    role: role
                });
                showToast("Usuário aprovado e configurado com sucesso!", false);
                await loadAdminUsers();
            } catch (err) {
                console.error(err);
                showToast("Erro ao aprovar usuário.", true);
                btn.disabled = false;
            }
        });
    });

    dom.adminUsersList.querySelectorAll('.btn-save-user').forEach(btn => {
        btn.addEventListener('click', async () => {
            const userId = btn.dataset.userId;
            const row = btn.closest('tr');
            const deptId = row.querySelector('.select-user-dept').value || null;
            const role = row.querySelector('.select-user-role').value;
            const name = row.querySelector('.input-user-name').value.trim();

            if (!name) {
                showToast("O nome do usuário não pode estar em branco!", true);
                return;
            }

            btn.disabled = true;
            try {
                await api.updateProfile(userId, {
                    name: name,
                    department_id: deptId,
                    role: role
                });
                showToast("Configurações do usuário salvas com sucesso!", false);
                await loadAdminUsers();
            } catch (err) {
                console.error(err);
                showToast("Erro ao salvar perfil do usuário.", true);
                btn.disabled = false;
            }
        });
    });

    // Ação de excluir colaborador
    dom.adminUsersList.querySelectorAll('.btn-delete-user').forEach(btn => {
        btn.addEventListener('click', async () => {
            const userId = btn.dataset.userId;
            const row = btn.closest('tr');
            const name = row.querySelector('.input-user-name').value.trim();

            if (confirm(`Tem certeza que deseja EXCLUIR permanentemente o cadastro de "${name}"? Esta ação excluirá a conta e todos os dados vinculados, não podendo ser desfeita.`)) {
                btn.disabled = true;
                try {
                    await api.adminDeleteUser(userId);
                    showToast(`Colaborador "${name}" excluído com sucesso!`, false);
                    await loadAdminUsers();
                } catch (err) {
                    console.error(err);
                    showToast("Erro ao excluir usuário: " + err.message, true);
                    btn.disabled = false;
                }
            }
        });
    });
}

// -------------------------------------------------------------
// Painel Administrativo de Setores (Somente T.I)
// -------------------------------------------------------------
function renderAdminDepts() {
    if (state.departments.length === 0) {
        dom.adminDeptsList.innerHTML = '<li>Sem setores cadastrados no momento.</li>';
        return;
    }

    dom.adminDeptsList.innerHTML = state.departments.map(d => `
        <li style="display:flex; justify-content:space-between; align-items:center; padding:12px 16px; border:1px solid var(--border-color); border-radius:var(--radius-sm); background:white;">
            <span style="font-weight:600; color:#001c57;">${escapeHTML(d.name)}</span>
            <span style="font-size:12px; color:var(--text-muted);">Setor ID: ${d.id.substring(0,8)}...</span>
        </li>
    `).join('');
}

async function handleCreateDept(e) {
    e.preventDefault();
    const nameInput = document.getElementById('dept-name');
    const name = nameInput.value.trim();

    if (!name) return;

    const submitBtn = dom.newDeptForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;

    try {
        const newDept = await api.createDepartment(name);
        showToast(`Setor "${newDept.name}" criado com sucesso!`, false);
        nameInput.value = '';
        state.departments = await api.getDepartments();
        renderAdminDepts();
    } catch (err) {
        console.error(err);
        showToast("Não foi possível criar o setor. Verifique se o nome já existe.", true);
    } finally {
        submitBtn.disabled = false;
    }
}

// -------------------------------------------------------------
// Tratamento de Eventos e Envio de Mensagens
// -------------------------------------------------------------
async function handleSendComment(e) {
    e.preventDefault();
    const content = dom.commentInput.value.trim();
    if (!content && commentFiles.length === 0) return;
    if (!state.selectedTicket) return;

    dom.commentInput.disabled = true;
    const sendBtn = dom.commentForm.querySelector('button[type="submit"]');
    sendBtn.disabled = true;

    try {
        let finalContent = content;
        if (commentFiles.length > 0) {
            const file = commentFiles[0];
            // Envia o arquivo para a pasta do chamado
            const uploadRes = await api.uploadAttachment(state.selectedTicket.id, file);
            // Identifica o nome limpo e gera o marcador de anexo
            const cleanPath = uploadRes.path.split('/').pop();
            finalContent = `[ATTACHMENT:${cleanPath}] ${content}`;
        }

        await api.addTicketComment(state.selectedTicket.id, state.userProfile.id, finalContent);
        
        // Limpar formulário de comentário e arquivo anexo
        dom.commentInput.value = '';
        commentFiles = [];
        const commentFileInput = document.getElementById('comment-file-input');
        if (commentFileInput) commentFileInput.value = '';
        const previewList = document.getElementById('comment-file-preview-list');
        if (previewList) previewList.innerHTML = '';
        
        await loadTicketComments(state.selectedTicket.id);
        
        // Atualizar lista geral de anexos do chamado
        await loadTicketAttachments(state.selectedTicket.id);
    } catch (err) {
        console.error(err);
        showToast("Erro ao enviar comentário ou anexo.", true);
    } finally {
        dom.commentInput.disabled = false;
        sendBtn.disabled = false;
        dom.commentInput.focus();
    }
}

// -------------------------------------------------------------
// Autenticação (Login / Cadastro)
// -------------------------------------------------------------
async function handleAuthSubmit(e) {
    e.preventDefault();
    
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const name = document.getElementById('auth-name').value.trim();

    if (!email || !password || (authMode === 'register' && !name)) {
        showToast("Preencha todos os campos requeridos.", true);
        return;
    }

    const originalText = dom.authSubmitBtn.innerHTML;
    dom.authSubmitBtn.innerHTML = '<div class="spinner" style="width:16px; height:16px; border-top-color:white;"></div> processando...';
    dom.authSubmitBtn.disabled = true;

    try {
        if (authMode === 'login') {
            await api.loginUser(email, password);
            showToast("Login realizado com sucesso!", false);
        } else {
            await api.registerUser(email, password, name);
            showToast("Cadastro realizado! Aguardando ativação.", false);
        }
        await checkSession();
    } catch (err) {
        console.error(err);
        let errorMsg = "Falha na autenticação.";
        if (err.message === "Invalid login credentials") {
            errorMsg = "E-mail ou senha incorretos.";
        } else if (err.message.includes("Password")) {
            errorMsg = "A senha deve ter no mínimo 6 caracteres.";
        } else {
            errorMsg = err.message;
        }
        showToast(errorMsg, true);
        dom.authSubmitBtn.innerHTML = originalText;
        dom.authSubmitBtn.disabled = false;
    }
}

function toggleAuthMode() {
    authMode = (authMode === 'login') ? 'register' : 'login';
    resetAuthForm();
}

function resetAuthForm() {
    dom.loginForm.reset();
    if (authMode === 'login') {
        dom.authCardTitle.innerText = "Acessar Sistema";
        dom.authCardSubtitle.innerText = "Insira suas credenciais para entrar no Portal de Chamados.";
        dom.authSubmitBtn.innerText = "Entrar no Sistema";
        dom.toggleAuthBtn.innerText = "Criar nova conta de funcionador";
        dom.registerFields.style.display = 'none';
        document.getElementById('auth-name').required = false;
    } else {
        dom.authCardTitle.innerText = "Criar Conta";
        dom.authCardSubtitle.innerText = "Cadastre-se para abrir chamados na sua empresa.";
        dom.authSubmitBtn.innerText = "Cadastrar Usuário";
        dom.toggleAuthBtn.innerText = "Já possui login? Acesse aqui";
        dom.registerFields.style.display = 'block';
        document.getElementById('auth-name').required = true;
    }
}

async function handleLogout() {
    try {
        await api.logoutUser();
        cleanRealtimeSubscriptions();
        state.currentUser = null;
        state.userProfile = null;
        state.tickets = [];
        state.activeTab = 'portal';
        showToast("Sessão finalizada com sucesso.", false);
        showView('auth');
    } catch (err) {
        console.error(err);
        showToast("Erro ao deslogar.", true);
    }
}

// Alterna e gerencia o tema global
function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
    
    // Atualiza ícones dos botões de alternância
    const isDark = theme === 'dark';
    
    const iconNavbar = document.getElementById('theme-toggle-icon-navbar');
    const iconFloating = document.getElementById('theme-toggle-icon-floating');
    
    if (iconNavbar) {
        iconNavbar.className = isDark ? 'bi bi-sun-fill' : 'bi bi-moon-fill';
    }
    if (iconFloating) {
        iconFloating.className = isDark ? 'bi bi-sun-fill' : 'bi bi-moon-fill';
    }
    
    // Recriar gráficos se o usuário de TI estiver vendo o dashboard
    if (state.currentUser && state.userProfile && state.userProfile.role === 'TI' && state.activeView === 'dashboard') {
        renderMetricsDashboard();
    }
}

function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    showToast(`Tema ${nextTheme === 'dark' ? 'escuro' : 'claro'} ativado!`);
}

// -------------------------------------------------------------
// Listeners e Utilitários de Eventos
// -------------------------------------------------------------
function setupEventListeners() {
    // Auth
    dom.loginForm.addEventListener('submit', handleAuthSubmit);
    dom.toggleAuthBtn.addEventListener('click', toggleAuthMode);
    dom.logoutBtnNavbar.addEventListener('click', handleLogout);
    
    // Alternância de Tema
    if (dom.themeToggleNavbar) dom.themeToggleNavbar.addEventListener('click', toggleTheme);
    if (dom.themeToggleFloating) dom.themeToggleFloating.addEventListener('click', toggleTheme);
    
    // Voltar para o portal
    dom.btnBackPortal.addEventListener('click', (e) => {
        e.preventDefault();
        switchTab('portal');
    });
    
    // Novo Chamado
    dom.newTicketForm.addEventListener('submit', handleCreateTicket);
    
    // Setores de Apoio (Adicionado na Fase 3)
    dom.ticketTargetDept.addEventListener('change', () => {
        newTicketSupportDepts = [];
        renderNewTicketSupportBadges();
        populateSupportDepartmentsDropdown();
    });
    
    dom.ticketSupportDeptSelect.addEventListener('change', () => {
        const selectedId = dom.ticketSupportDeptSelect.value;
        if (selectedId && !newTicketSupportDepts.includes(selectedId)) {
            newTicketSupportDepts.push(selectedId);
            renderNewTicketSupportBadges();
            populateSupportDepartmentsDropdown();
        }
    });
    
    // Chat e comentários
    dom.commentForm.addEventListener('submit', handleSendComment);
    
    // Abrir arquivos nas bolhas do chat (Event delegation)
    dom.modalCommentsList.addEventListener('click', async (e) => {
        const btn = e.target.closest('.btn-view-attachment');
        if (btn) {
            e.preventDefault();
            const fileName = btn.dataset.fileName;
            if (state.selectedTicket && fileName) {
                try {
                    const signedUrl = await api.getAttachmentUrl(state.selectedTicket.id, fileName);
                    window.open(signedUrl, '_blank');
                } catch (err) {
                    console.error("Erro ao carregar link assinado:", err);
                    showToast("Erro ao abrir anexo.", true);
                }
            }
        }
    });

    // Inicializar dropzones de arquivos
    setupFileDropzones();
    setupCommentFileAttach();
    
    // Modal fechar ao clicar no X ou fora dele
    dom.ticketModal.querySelector('.modal-close').addEventListener('click', () => {
        dom.ticketModal.style.display = 'none';
        state.selectedTicket = null;
    });
    dom.ticketModal.addEventListener('click', (e) => {
        if (e.target === dom.ticketModal) {
            dom.ticketModal.style.display = 'none';
            state.selectedTicket = null;
        }
    });

    // Controle do chamado no painel de detalhes
    dom.controlStatusSelect.addEventListener('change', handleTicketUpdate);
    dom.controlAssignSelect.addEventListener('change', handleTicketUpdate);

    // Botão de deletar chamado (Somente T.I)
    const deleteTicketBtn = document.getElementById('btn-delete-ticket');
    if (deleteTicketBtn) {
        deleteTicketBtn.addEventListener('click', handleDeleteTicket);
    }

    // Novo Setor
    dom.newDeptForm.addEventListener('submit', handleCreateDept);

    // Cadastro de Usuários pelo Admin de TI
    if (dom.adminCreateUserForm) {
        dom.adminCreateUserForm.addEventListener('submit', handleAdminCreateUser);
    }

    // Barra de Filtros (Cliques para recarregar lista filtrada)
    document.getElementById('my-filter-status').addEventListener('change', () => renderTicketsList('my_tickets'));
    document.getElementById('my-filter-priority').addEventListener('change', () => renderTicketsList('my_tickets'));
    document.getElementById('dept-filter-status').addEventListener('change', () => renderTicketsList('dept_tickets'));
    document.getElementById('dept-filter-priority').addEventListener('change', () => renderTicketsList('dept_tickets'));
    
    // Filtros de TI para todos os chamados
    const allFilterStatus = document.getElementById('all-filter-status');
    const allFilterPriority = document.getElementById('all-filter-priority');
    if (allFilterStatus) allFilterStatus.addEventListener('change', () => renderTicketsList('all_tickets'));
    if (allFilterPriority) allFilterPriority.addEventListener('change', () => renderTicketsList('all_tickets'));

    // Botão de re-checagem de sessão na tela de pendência (caso TI já tenha aprovado)
    document.getElementById('btn-pending-refresh').addEventListener('click', async () => {
        const btn = document.getElementById('btn-pending-refresh');
        btn.innerHTML = '<div class="spinner" style="width:14px; height:14px;"></div> Verificando...';
        btn.disabled = true;
        await checkSession();
        btn.innerHTML = 'Verificar Aprovação';
        btn.disabled = false;
    });

    // Recarregar/limpar notificações quando o usuário volta para a aba
    window.addEventListener('focus', () => {
        if (state.selectedTicket && state.userProfile) {
            localStorage.setItem(`ticket_last_viewed_${state.selectedTicket.id}_${state.userProfile.id}`, new Date().toISOString());
            renderTicketsList(state.activeTab);
        }
    });
}

// Renderizar mensagens curtas de notificação (Toast)
function showToast(message, isError = false) {
    const toast = document.createElement('div');
    toast.className = `toast ${isError ? 'toast-error' : 'toast-success'}`;
    toast.innerHTML = `
        <i class="${isError ? 'bi bi-exclamation-triangle' : 'bi bi-check-circle'}"></i>
        <span>${escapeHTML(message)}</span>
    `;
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 250);
    }, 4000);
}

// Escapar caracteres perigosos p/ evitar HTML Injection (Segurança)
function escapeHTML(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, 
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag] || tag)
    );
}

// -------------------------------------------------------------
// Funções da Fase 2 (SLAs, Realtime, Dashboard e Anexos)
// -------------------------------------------------------------

// Retorna o badge com status de SLA do chamado
function getSLABadge(ticket) {
    if (!ticket.due_date) return '';
    
    const isCompleted = ticket.status === 'resolved' || ticket.status === 'closed';
    const dueDate = new Date(ticket.due_date);
    const now = new Date();
    
    if (isCompleted) {
        return `<span class="badge-sla badge-sla-normal"><i class="bi bi-check-all"></i> SLA Resolvido</span>`;
    }
    
    const diffMs = dueDate - now;
    if (diffMs < 0) {
        // Atrasado!
        const overdueMs = Math.abs(diffMs);
        const hours = Math.floor(overdueMs / (1000 * 60 * 60));
        const minutes = Math.floor((overdueMs % (1000 * 60 * 60)) / (1000 * 60));
        let overdueText = '';
        if (hours > 0) {
            overdueText = `Atrasado há ${hours}h ${minutes}m`;
        } else {
            overdueText = `Atrasado há ${minutes}m`;
        }
        return `<span class="badge-sla badge-sla-overdue"><i class="bi bi-clock-fill"></i> ${overdueText}</span>`;
    } else {
        // No prazo
        const remainingMs = diffMs;
        const hours = Math.floor(remainingMs / (1000 * 60 * 60));
        const minutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
        let remainingText = '';
        if (hours > 24) {
            const days = Math.floor(hours / 24);
            remainingText = `Resta(m) ${days} dia(s)`;
        } else if (hours > 0) {
            remainingText = `Resta(m) ${hours}h ${minutes}m`;
        } else {
            remainingText = `Resta(m) ${minutes}m`;
        }
        
        // Se faltar menos de 2 horas, mostramos alerta amarelo
        const badgeClass = hours < 2 ? 'badge-sla-alert' : 'badge-sla-normal';
        const iconClass = hours < 2 ? 'bi-exclamation-circle-fill' : 'bi-clock';
        return `<span class="badge-sla ${badgeClass}"><i class="bi ${iconClass}"></i> ${remainingText}</span>`;
    }
}

// Configura inscrições em tempo real do Supabase
function setupRealtimeSubscriptions() {
    cleanRealtimeSubscriptions();

    console.log("Configurando inscrições em tempo real...");

    // 1. Ouvir alterações nos chamados
    ticketsSubscription = api.supabase
        .channel('public:tickets')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets' }, async (payload) => {
            console.log('Realtime Ticket Change:', payload);
            try {
                // Toca som de alerta ao receber chamado
                if (payload.eventType === 'INSERT') {
                    const newT = payload.new;
                    const myId = state.userProfile.id;
                    const myDeptId = state.userProfile.department_id;
                    const isTI = state.userProfile.role === 'TI';
                    // Se não foi o próprio usuário que criou
                    if (newT.created_by !== myId) {
                        // Se o usuário atual é TI, ou o setor destino é o do usuário, ou é o técnico atribuído
                        if (isTI || newT.target_department_id === myDeptId || newT.assigned_to === myId) {
                            playNewTicketSound();
                            showDesktopNotification(
                                "Novo Chamado Recebido", 
                                `Assunto: ${newT.title}`,
                                () => {
                                    window.focus();
                                    openTicketDetails(newT.id);
                                }
                            );
                        }
                    }
                } else if (payload.eventType === 'UPDATE') {
                    const newT = payload.new;
                    const oldT = payload.old;
                    const myId = state.userProfile.id;
                    // Se foi atribuído a mim agora
                    if (newT.assigned_to === myId && (!oldT || oldT.assigned_to !== myId)) {
                        playNewTicketSound();
                        showDesktopNotification(
                            "Chamado Atribuído a Você", 
                            `Você foi designado como atendente do chamado: ${newT.title}`,
                            () => {
                                window.focus();
                                openTicketDetails(newT.id);
                            }
                        );
                    }
                }

                // Atualizar estado global
                state.tickets = await api.getTickets(state.userProfile);
                renderStats();
                renderTicketsList(state.activeTab);
                
                // Se o chamado aberto no modal foi alterado
                if (state.selectedTicket && payload.new && state.selectedTicket.id === payload.new.id) {
                    const updatedTicket = state.tickets.find(t => t.id === payload.new.id);
                    if (updatedTicket) {
                        state.selectedTicket = updatedTicket;
                        dom.modalTicketTitle.innerText = updatedTicket.title;
                        dom.controlStatusSelect.value = updatedTicket.status;
                        dom.controlAssignSelect.value = updatedTicket.assigned_to || "";
                        
                        const dateStr = new Date(updatedTicket.created_at).toLocaleDateString('pt-BR', {
                            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
                        });
                        const creatorName = updatedTicket.creator ? updatedTicket.creator.name : 'N/A';
                        const targetDeptName = updatedTicket.target_department ? updatedTicket.target_department.name : 'Sem Setor';
                        dom.modalTicketMeta.innerHTML = `
                            <span class="meta-item"><i class="bi bi-calendar3"></i> Criado em: ${dateStr}</span>
                            <span class="meta-item"><i class="bi bi-person"></i> Por: ${escapeHTML(creatorName)}</span>
                            <span class="meta-item"><i class="bi bi-arrow-right-short"></i> Setor: ${escapeHTML(targetDeptName)}</span>
                            ${getSLABadge(updatedTicket)}
                        `;
                    }
                }

                // Se o chamado aberto no modal foi excluído por outro usuário/admin
                if (state.selectedTicket && payload.eventType === 'DELETE' && payload.old && state.selectedTicket.id === payload.old.id) {
                    showToast("Este chamado foi excluído pelo Administrador.", true);
                    dom.ticketModal.style.display = 'none';
                    state.selectedTicket = null;
                }

                // Se estiver na aba Dashboard de TI, atualizar os gráficos
                if (state.activeTab === 'dashboard' && state.userProfile.role === 'TI') {
                    renderMetricsDashboard();
                }
            } catch (err) {
                console.error("Erro ao atualizar dados em tempo real:", err);
            }
        })
        .subscribe();

    // 2. Ouvir alterações em comentários do chat
    commentsSubscription = api.supabase
        .channel('public:ticket_comments')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ticket_comments' }, async (payload) => {
            console.log('Realtime Comment Change:', payload);
            try {
                const newComment = payload.new;
                const myId = state.userProfile.id;
                
                // Buscar chamados mais recentes para garantir que a lista de comentários local esteja em sincronia e possamos gerar a notificação/badge
                state.tickets = await api.getTickets(state.userProfile);
                
                // Se a mensagem não foi enviada por mim
                if (newComment.user_id !== myId) {
                    // E o chamado da mensagem está entre os que tenho acesso
                    const isMyTicket = state.tickets.some(t => t.id === newComment.ticket_id);
                    if (isMyTicket) {
                        playNewMessageSound();
                        
                        // Atualiza timestamp local se estiver com o chamado aberto e a página visível
                        const isModalOpenForThis = state.selectedTicket && state.selectedTicket.id === newComment.ticket_id;
                        if (isModalOpenForThis && document.visibilityState === 'visible') {
                            localStorage.setItem(`ticket_last_viewed_${newComment.ticket_id}_${state.userProfile.id}`, new Date().toISOString());
                        }
                        
                        // Mostrar notificação se o usuário não estiver com o modal daquele chamado aberto ou aba inativa
                        if (!isModalOpenForThis || document.visibilityState === 'hidden') {
                            const ticket = state.tickets.find(t => t.id === newComment.ticket_id);
                            const ticketTitle = ticket ? ticket.title : 'Chamado';
                            showDesktopNotification(
                                `Nova Mensagem: ${ticketTitle}`,
                                newComment.content.startsWith('[ATTACHMENT:') ? "Enviou um anexo." : newComment.content,
                                () => {
                                    window.focus();
                                    openTicketDetails(newComment.ticket_id);
                                }
                            );
                        }
                    }
                }
                
                // Re-renderizar estatísticas e listagem para que o badge vermelho "Nova Mensagem" apareça ou atualize instantaneamente
                renderStats();
                renderTicketsList(state.activeTab);
                
                if (state.selectedTicket && payload.new.ticket_id === state.selectedTicket.id) {
                    await loadTicketComments(state.selectedTicket.id);
                }
            } catch (err) {
                console.error(err);
            }
        })
        .subscribe();

    // 3. Ouvir alterações em setores de apoio (Fase 3)
    supportDeptsSubscription = api.supabase
        .channel('public:ticket_support_departments')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ticket_support_departments' }, async (payload) => {
            console.log('Realtime Support Depts Change:', payload);
            try {
                const oldTickets = [...state.tickets];
                state.tickets = await api.getTickets(state.userProfile);
                renderStats();
                renderTicketsList(state.activeTab);
                
                // Se fomos adicionados como setor de apoio em um chamado que não tínhamos acesso antes
                if (payload.eventType === 'INSERT' && payload.new.department_id === state.userProfile.department_id) {
                    const wasAlreadyInList = oldTickets.some(t => t.id === payload.new.ticket_id);
                    if (!wasAlreadyInList) {
                        playNewTicketSound();
                        const ticket = state.tickets.find(t => t.id === payload.new.ticket_id);
                        const title = ticket ? ticket.title : 'Colaboração de Setor';
                        showDesktopNotification(
                            "Novo Chamado de Apoio", 
                            `Seu setor foi adicionado como apoio no chamado: ${title}`,
                            () => {
                                window.focus();
                                openTicketDetails(payload.new.ticket_id);
                            }
                        );
                    }
                }

                if (state.selectedTicket) {
                    const updatedTicket = state.tickets.find(t => t.id === state.selectedTicket.id);
                    if (updatedTicket) {
                        state.selectedTicket = updatedTicket;
                        renderModalSupportDepts(updatedTicket);
                    }
                }
            } catch (err) {
                console.error("Erro ao processar alteração de setores de apoio em tempo real:", err);
            }
        })
        .subscribe();
}

// Desinscrever canais em tempo real
function cleanRealtimeSubscriptions() {
    if (ticketsSubscription) {
        api.supabase.removeChannel(ticketsSubscription);
        ticketsSubscription = null;
    }
    if (commentsSubscription) {
        api.supabase.removeChannel(commentsSubscription);
        commentsSubscription = null;
    }
    if (supportDeptsSubscription) {
        api.supabase.removeChannel(supportDeptsSubscription);
        supportDeptsSubscription = null;
    }
}

// Inicializar e desenhar os gráficos do Dashboard de TI
function renderMetricsDashboard() {
    if (state.userProfile.role !== 'TI') return;

    // 1. Calcular indicadores rápidos
    const resolvedTickets = state.tickets.filter(t => t.status === 'resolved' || t.status === 'closed');
    const ticketsWithDueDate = resolvedTickets.filter(t => t.due_date);
    let slaCompliance = 100;
    if (ticketsWithDueDate.length > 0) {
        const compliantCount = ticketsWithDueDate.filter(t => new Date(t.updated_at) <= new Date(t.due_date)).length;
        slaCompliance = Math.round((compliantCount / ticketsWithDueDate.length) * 100);
    }
    document.getElementById('metric-sla-compliance').innerText = `${slaCompliance}%`;

    const activeTickets = state.tickets.filter(t => t.status !== 'resolved' && t.status !== 'closed');
    const overdueCount = activeTickets.filter(t => t.due_date && new Date(t.due_date) < new Date()).length;
    document.getElementById('metric-overdue-count').innerText = overdueCount;

    let avgResolutionText = '--';
    if (resolvedTickets.length > 0) {
        let totalMs = 0;
        resolvedTickets.forEach(t => {
            const created = new Date(t.created_at);
            const resolved = new Date(t.updated_at);
            totalMs += (resolved - created);
        });
        const avgMs = totalMs / resolvedTickets.length;
        const avgHours = Math.round(avgMs / (1000 * 60 * 60));
        if (avgHours < 1) {
            const avgMins = Math.round(avgMs / (1000 * 60));
            avgResolutionText = `${avgMins} min`;
        } else if (avgHours > 24) {
            const avgDays = Math.round(avgHours / 24);
            avgResolutionText = `${avgDays} dia(s)`;
        } else {
            avgResolutionText = `${avgHours} hora(s)`;
        }
    }
    document.getElementById('metric-avg-resolution').innerText = avgResolutionText;

    // 2. Destruir instâncias antigas se existirem
    if (chartInstances.status) chartInstances.status.destroy();
    if (chartInstances.departments) chartInstances.departments.destroy();
    if (chartInstances.priorities) chartInstances.priorities.destroy();

    // 3. Obter cores de acordo com o tema ativo
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textColor = isDark ? '#94a3b8' : '#525252';
    const cardBgColor = isDark ? '#131b2e' : '#ffffff';
    const priorityBgs = isDark ? 
        ['rgba(15, 98, 254, 0.25)', 'rgba(25, 135, 84, 0.25)', 'rgba(245, 158, 11, 0.25)', 'rgba(218, 30, 40, 0.25)'] :
        ['#edf5ff', '#e2f9e9', '#fef3c7', '#fff1f1'];

    // 4. Gráfico de Status (Doughnut)
    const statusCounts = { open: 0, in_progress: 0, resolved: 0, closed: 0 };
    state.tickets.forEach(t => {
        if (statusCounts[t.status] !== undefined) statusCounts[t.status]++;
    });

    const ctxStatus = document.getElementById('chart-status').getContext('2d');
    chartInstances.status = new Chart(ctxStatus, {
        type: 'doughnut',
        data: {
            labels: ['Aberto', 'Em Atendimento', 'Resolvido', 'Fechado'],
            datasets: [{
                data: [statusCounts.open, statusCounts.in_progress, statusCounts.resolved, statusCounts.closed],
                backgroundColor: ['#0f62fe', '#f59e0b', '#198754', '#6f767e'],
                borderWidth: 2,
                borderColor: cardBgColor
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { 
                    position: 'bottom', 
                    labels: { 
                        boxWidth: 12, 
                        color: textColor,
                        font: { family: 'Inter', size: 12 } 
                    } 
                }
            }
        }
    });

    // 5. Gráfico de Chamados por Setor (Horizontal Bar)
    const deptCounts = {};
    state.departments.forEach(d => {
        deptCounts[d.name] = 0;
    });
    state.tickets.forEach(t => {
        const deptName = t.target_department ? t.target_department.name : 'Outros';
        if (deptCounts[deptName] !== undefined) deptCounts[deptName]++;
        else deptCounts[deptName] = 1;
    });

    const deptLabels = Object.keys(deptCounts);
    const deptData = Object.values(deptCounts);

    const ctxDept = document.getElementById('chart-departments').getContext('2d');
    chartInstances.departments = new Chart(ctxDept, {
        type: 'bar',
        data: {
            labels: deptLabels,
            datasets: [{
                label: 'Volume de Chamados',
                data: deptData,
                backgroundColor: '#0f62fe',
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: 'y',
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: { grid: { display: false }, ticks: { precision: 0, color: textColor } },
                y: { grid: { display: false }, ticks: { color: textColor } }
            }
        }
    });

    // 6. Gráfico de Prioridades (Bar)
    const priorityCounts = { low: 0, medium: 0, high: 0, urgent: 0 };
    state.tickets.forEach(t => {
        if (priorityCounts[t.priority] !== undefined) priorityCounts[t.priority]++;
    });

    const ctxPriority = document.getElementById('chart-priorities').getContext('2d');
    chartInstances.priorities = new Chart(ctxPriority, {
        type: 'bar',
        data: {
            labels: ['Baixa', 'Média', 'Alta', 'Urgente'],
            datasets: [{
                label: 'Volume',
                data: [priorityCounts.low, priorityCounts.medium, priorityCounts.high, priorityCounts.urgent],
                backgroundColor: priorityBgs,
                borderColor: ['#0f62fe', '#198754', '#f59e0b', '#da1e28'],
                borderWidth: 2,
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: textColor } },
                y: { grid: { display: false }, ticks: { precision: 0, color: textColor } }
            }
        }
    });
}

// Configura o drag and drop na abertura de chamados
function setupFileDropzones() {
    const dropzone = document.getElementById('ticket-file-dropzone');
    const fileInput = document.getElementById('ticket-file-input');
    const previewList = document.getElementById('ticket-file-preview-list');

    if (!dropzone || !fileInput) return;

    // Eventos
    dropzone.addEventListener('click', () => fileInput.click());

    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
            addSelectedFiles(e.dataTransfer.files);
        }
    });

    fileInput.addEventListener('change', () => {
        if (fileInput.files.length > 0) {
            addSelectedFiles(fileInput.files);
        }
    });

    function addSelectedFiles(filesList) {
        for (let i = 0; i < filesList.length; i++) {
            const file = filesList[i];
            if (file.size > 10 * 1024 * 1024) {
                showToast(`Arquivo "${file.name}" excede o limite de 10MB!`, true);
                continue;
            }
            if (!newTicketFiles.some(f => f.name === file.name && f.size === file.size)) {
                newTicketFiles.push(file);
            }
        }
        renderFilePreviews();
    }

    function renderFilePreviews() {
        previewList.innerHTML = newTicketFiles.map((file, idx) => `
            <div class="file-preview-item">
                <div class="file-preview-info">
                    <i class="bi bi-file-earmark-arrow-up"></i>
                    <span>${escapeHTML(file.name)} (${(file.size / 1024 / 1024).toFixed(2)} MB)</span>
                </div>
                <button type="button" class="file-remove-btn" data-index="${idx}">
                    <i class="bi bi-x-circle-fill"></i>
                </button>
            </div>
        `).join('');

        previewList.querySelectorAll('.file-remove-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.index);
                newTicketFiles.splice(idx, 1);
                renderFilePreviews();
            });
        });
    }
}

// Configura anexo no campo de comentários (chat)
function setupCommentFileAttach() {
    const attachBtn = document.getElementById('comment-attach-btn');
    const fileInput = document.getElementById('comment-file-input');
    const previewList = document.getElementById('comment-file-preview-list');

    if (!attachBtn || !fileInput) return;

    attachBtn.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', () => {
        if (fileInput.files.length > 0) {
            const file = fileInput.files[0];
            if (file.size > 10 * 1024 * 1024) {
                showToast(`Arquivo "${file.name}" excede o limite de 10MB!`, true);
                return;
            }
            commentFiles = [file];
            renderCommentFilePreviews();
        }
    });

    function renderCommentFilePreviews() {
        if (commentFiles.length === 0) {
            previewList.innerHTML = '';
            return;
        }
        const file = commentFiles[0];
        previewList.innerHTML = `
            <div class="file-preview-item" style="background: #f1f5f9;">
                <div class="file-preview-info">
                    <i class="bi bi-paperclip"></i>
                    <span>${escapeHTML(file.name)} (${(file.size / 1024 / 1024).toFixed(2)} MB)</span>
                </div>
                <button type="button" class="file-remove-btn" id="btn-remove-comment-file">
                    <i class="bi bi-x-circle-fill"></i>
                </button>
            </div>
        `;

        document.getElementById('btn-remove-comment-file').addEventListener('click', (e) => {
            e.stopPropagation();
            commentFiles = [];
            fileInput.value = '';
            previewList.innerHTML = '';
        });
    }
}

// Listar e renderizar os arquivos anexados a um chamado no modal de detalhes
async function loadTicketAttachments(ticketId) {
    const attachmentsSection = document.getElementById('modal-ticket-attachments-section');
    const attachmentsList = document.getElementById('modal-ticket-attachments-list');

    if (!attachmentsSection || !attachmentsList) return;

    attachmentsSection.style.display = 'none';
    attachmentsList.innerHTML = '';

    try {
        const files = await api.listAttachments(ticketId);
        const actualFiles = files.filter(f => f.name !== '.emptyFolderPlaceholder');

        if (actualFiles.length > 0) {
            attachmentsSection.style.display = 'block';
            attachmentsList.innerHTML = actualFiles.map(file => {
                const displayName = file.name.substring(14) || file.name;
                const isImage = /\.(gif|jpe?g|tiff?|png|webp|bmp)$/i.test(file.name);
                const icon = isImage ? 'bi-image' : 'bi-file-earmark-text';

                return `
                    <div class="attachment-item">
                        <a href="#" class="attachment-link btn-view-attachment" data-file-name="${escapeHTML(file.name)}">
                            <i class="bi ${icon}" style="font-size:16px; color:var(--primary);"></i>
                            <span>${escapeHTML(displayName)}</span>
                        </a>
                        <span style="font-size:11px; color:var(--text-muted);">(${(file.metadata.size / 1024 / 1024).toFixed(2)} MB)</span>
                    </div>
                `;
            }).join('');

            // Adicionar eventos de cliques para download seguro
            attachmentsList.querySelectorAll('.btn-view-attachment').forEach(link => {
                link.addEventListener('click', async (e) => {
                    e.preventDefault();
                    const fileName = link.dataset.fileName;
                    try {
                        const signedUrl = await api.getAttachmentUrl(ticketId, fileName);
                        window.open(signedUrl, '_blank');
                    } catch (err) {
                        console.error("Erro ao carregar anexo:", err);
                        showToast("Erro ao abrir anexo.", true);
                    }
                });
            });
        }
    } catch (err) {
        console.error("Erro ao listar anexos:", err);
    }
}
