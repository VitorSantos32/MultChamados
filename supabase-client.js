import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// Inicializa o cliente do Supabase
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/**
 * -----------------------------------------------------------------------------
 * Módulo de Autenticação e Perfis
 * -----------------------------------------------------------------------------
 */

// Obter usuário logado atualmente (autenticação Supabase)
export async function getCurrentUser() {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error) return null;
    return user;
}

// Obter o perfil detalhado do usuário na tabela public.profiles
export async function getUserProfile(userId) {
    const { data, error } = await supabase
        .from('profiles')
        .select(`
            id,
            name,
            email,
            role,
            status,
            department_id,
            departments(name)
        `)
        .eq('id', userId)
        .single();
    
    if (error) {
        console.error("Erro ao carregar perfil:", error);
        return null;
    }
    return data;
}

// Login
export async function loginUser(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
}

// Cadastro de novos usuários
export async function registerUser(email, password, name) {
    // Ao cadastrar, passamos o nome no metadata do usuário.
    // O trigger PostgreSQL (on_auth_user_created) pegará esse metadata
    // para preencher o perfil automaticamente com status 'pending'.
    const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
            data: {
                name: name
            }
        }
    });
    if (error) throw error;
    return data;
}

// Logout
export async function logoutUser() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
}

/**
 * -----------------------------------------------------------------------------
 * Módulo de Setores (Departments)
 * -----------------------------------------------------------------------------
 */

// Listar setores cadastrados
export async function getDepartments() {
    const { data, error } = await supabase
        .from('departments')
        .select('*')
        .order('name', { ascending: true });
    
    if (error) throw error;
    return data;
}

// Criar novo setor (Somente T.I)
export async function createDepartment(name) {
    const { data, error } = await supabase
        .from('departments')
        .insert([{ name }])
        .select();
    
    if (error) throw error;
    return data[0];
}

/**
 * -----------------------------------------------------------------------------
 * Módulo de Chamados (Tickets)
 * -----------------------------------------------------------------------------
 */

// Obter chamados de acordo com o perfil e permissões do usuário
export async function getTickets(profile) {
    const { data, error } = await supabase
        .from('tickets')
        .select(`
            id,
            title,
            description,
            status,
            priority,
            due_date,
            created_at,
            updated_at,
            created_by,
            target_department_id,
            assigned_to,
            creator:profiles!tickets_created_by_fkey(name, email),
            target_department:departments!tickets_target_department_id_fkey(name),
            assignee:profiles!tickets_assigned_to_fkey(name, email),
            support_departments:ticket_support_departments(department_id, department:departments(name)),
            comments:ticket_comments(created_at, user_id)
        `)
        .order('created_at', { ascending: false });

    if (error) throw error;
    return data;
}

// Criar um novo chamado com cálculo de SLA (due_date)
export async function createTicket(title, description, priority, targetDepartmentId, creatorId) {
    const now = new Date();
    let hoursToAdd = 24; // medium default
    if (priority === 'low') hoursToAdd = 48;
    else if (priority === 'medium') hoursToAdd = 24;
    else if (priority === 'high') hoursToAdd = 8;
    else if (priority === 'urgent') hoursToAdd = 4;
    
    const dueDate = new Date(now.getTime() + hoursToAdd * 60 * 60 * 1000);

    const { data, error } = await supabase
        .from('tickets')
        .insert([{
            title,
            description,
            priority,
            target_department_id: targetDepartmentId,
            created_by: creatorId,
            status: 'open',
            due_date: dueDate.toISOString()
        }])
        .select();

    if (error) throw error;
    return data[0];
}

// Atualizar o status ou o atendente de um chamado
export async function updateTicket(ticketId, updates) {
    const { data, error } = await supabase
        .from('tickets')
        .update(updates)
        .eq('id', ticketId)
        .select();

    if (error) throw error;
    return data[0];
}

// Excluir um chamado (Somente T.I)
export async function deleteTicket(ticketId) {
    const { data, error } = await supabase
        .from('tickets')
        .delete()
        .eq('id', ticketId)
        .select();

    if (error) throw error;
    return data;
}

// --- Setores de Apoio (Adicionado na Fase 3) ---

// Adicionar setor de apoio a um chamado
export async function addTicketSupportDepartment(ticketId, departmentId) {
    const { data, error } = await supabase
        .from('ticket_support_departments')
        .insert([{ ticket_id: ticketId, department_id: departmentId }])
        .select();
    if (error) throw error;
    return data;
}

// Remover setor de apoio de um chamado
export async function removeTicketSupportDepartment(ticketId, departmentId) {
    const { data, error } = await supabase
        .from('ticket_support_departments')
        .delete()
        .eq('ticket_id', ticketId)
        .eq('department_id', departmentId)
        .select();
    if (error) throw error;
    return data;
}


/**
 * -----------------------------------------------------------------------------
 * Módulo de Comentários / Interações
 * -----------------------------------------------------------------------------
 */

// Listar comentários de um chamado específico
export async function getTicketComments(ticketId) {
    const { data, error } = await supabase
        .from('ticket_comments')
        .select(`
            id,
            content,
            created_at,
            user_id,
            profile:profiles(name, role, departments(name))
        `)
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true });

    if (error) throw error;
    return data;
}

// Inserir um comentário
export async function addTicketComment(ticketId, userId, content) {
    const { data, error } = await supabase
        .from('ticket_comments')
        .insert([{
            ticket_id: ticketId,
            user_id: userId,
            content: content
        }])
        .select();

    if (error) throw error;
    return data[0];
}

/**
 * -----------------------------------------------------------------------------
 * Módulo do Administrador - Usuários (Somente T.I)
 * -----------------------------------------------------------------------------
 */

// Listar todos os usuários da empresa
export async function getAllProfiles() {
    const { data, error } = await supabase
        .from('profiles')
        .select(`
            id,
            name,
            email,
            role,
            status,
            department_id,
            department:departments(name)
        `)
        .order('name', { ascending: true });

    if (error) throw error;
    return data;
}

// Atualizar status, setor ou cargo do usuário (Aprovação / Gerenciamento)
export async function updateProfile(userId, updates) {
    const { data, error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select();

    if (error) throw error;
    return data[0];
}

// Criar usuário diretamente do painel de TI (sem precisar de confirmação de e-mail)
export async function adminCreateUser(email, password, name, role, departmentId) {
    const { data, error } = await supabase.rpc('admin_create_user', {
        email,
        password,
        name,
        role,
        department_id: departmentId
    });
    if (error) throw error;
    return data;
}

// Excluir usuário permanentemente do banco de dados (TI apenas)
export async function adminDeleteUser(userId) {
    const { data, error } = await supabase.rpc('admin_delete_user', {
        target_user_id: userId
    });
    if (error) throw error;
    return data;
}

/**
 * -----------------------------------------------------------------------------
 * Módulo de Armazenamento (Supabase Storage - Anexos)
 * -----------------------------------------------------------------------------
 */

// Fazer upload de um anexo para um chamado
export async function uploadAttachment(ticketId, file) {
    // Limpar o nome do arquivo para evitar problemas de caracteres especiais
    const cleanFileName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
    const filePath = `${ticketId}/${Date.now()}_${cleanFileName}`;

    const { data, error } = await supabase.storage
        .from('ticket-attachments')
        .upload(filePath, file);

    if (error) throw error;
    return data; // Retorna { path: "..." }
}

// Listar anexos de um chamado
export async function listAttachments(ticketId) {
    const { data, error } = await supabase.storage
        .from('ticket-attachments')
        .list(ticketId, {
            limit: 100,
            sortBy: { column: 'name', order: 'asc' }
        });
    if (error) throw error;
    return data || []; // Retorna lista de metadados dos arquivos
}

// Obter URL pública ou assinada do anexo
export async function getAttachmentUrl(ticketId, fileName) {
    const { data, error } = await supabase.storage
        .from('ticket-attachments')
        .createSignedUrl(`${ticketId}/${fileName}`, 60 * 60); // Link válido por 1 hora
    if (error) throw error;
    return data.signedUrl;
}

// Deletar um anexo
export async function deleteAttachment(ticketId, fileName) {
    const { data, error } = await supabase.storage
        .from('ticket-attachments')
        .remove([`${ticketId}/${fileName}`]);
    if (error) throw error;
    return data;
}

export { supabase };
