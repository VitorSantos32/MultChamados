-- Habilitar a extensão pgcrypto se necessário (geralmente ativa por padrão)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Tabela de Setores
CREATE TABLE IF NOT EXISTS public.departments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 2. Tabela de Perfis de Usuários (estendendo auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'colaborador' CHECK (role IN ('TI', 'colaborador')),
    department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 3. Tabela de Chamados
CREATE TABLE IF NOT EXISTS public.tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    target_department_id UUID NOT NULL REFERENCES public.departments(id),
    assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    due_date TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 4. Tabela de Comentários / Histórico
CREATE TABLE IF NOT EXISTS public.ticket_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 5. Tabela de Setores de Apoio (Adicionado na Fase 3)
CREATE TABLE IF NOT EXISTS public.ticket_support_departments (
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    PRIMARY KEY (ticket_id, department_id)
);

-- -------------------------------------------------------------
-- Gatilhos e Funções Auxiliares
-- -------------------------------------------------------------

-- Função para atualizar a data de alteração do chamado
CREATE OR REPLACE FUNCTION public.update_modified_column()
RETURNS trigger AS $$
BEGIN
    new.updated_at = now();
    RETURN new;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER update_ticket_modtime
    BEFORE UPDATE ON public.tickets
    FOR EACH ROW EXECUTE FUNCTION public.update_modified_column();

-- Funções auxiliares com SECURITY DEFINER para evitar recursão infinita nas políticas RLS
CREATE OR REPLACE FUNCTION public.get_user_status(user_id UUID)
RETURNS TEXT AS $$
DECLARE
    user_status TEXT;
BEGIN
    SELECT status INTO user_status FROM public.profiles WHERE id = user_id;
    RETURN user_status;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.get_user_role(user_id UUID)
RETURNS TEXT AS $$
DECLARE
    user_role TEXT;
BEGIN
    SELECT role INTO user_role FROM public.profiles WHERE id = user_id;
    RETURN user_role;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.get_user_dept(user_id UUID)
RETURNS UUID AS $$
DECLARE
    user_dept UUID;
BEGIN
    SELECT department_id INTO user_dept FROM public.profiles WHERE id = user_id;
    RETURN user_dept;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Função can_read_ticket (SECURITY DEFINER) para evitar recursão de RLS
CREATE OR REPLACE FUNCTION public.can_read_ticket(t_id UUID, u_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    u_role TEXT;
    u_dept UUID;
    t_creator UUID;
    t_assigned UUID;
    t_target_dept UUID;
    is_support BOOLEAN;
BEGIN
    SELECT role, department_id INTO u_role, u_dept FROM public.profiles WHERE id = u_id;
    
    IF u_role = 'TI' THEN
        RETURN TRUE;
    END IF;

    SELECT created_by, assigned_to, target_department_id INTO t_creator, t_assigned, t_target_dept 
    FROM public.tickets WHERE id = t_id;

    IF t_creator = u_id OR t_assigned = u_id OR t_target_dept = u_dept THEN
        RETURN TRUE;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.ticket_support_departments 
        WHERE ticket_id = t_id AND department_id = u_dept
    ) INTO is_support;

    RETURN is_support;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Função can_manage_ticket_support (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.can_manage_ticket_support(t_id UUID, u_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    u_role TEXT;
    u_dept UUID;
    t_creator UUID;
    t_assigned UUID;
    t_target_dept UUID;
BEGIN
    SELECT role, department_id INTO u_role, u_dept FROM public.profiles WHERE id = u_id;
    
    IF u_role = 'TI' THEN
        RETURN TRUE;
    END IF;

    SELECT created_by, assigned_to, target_department_id INTO t_creator, t_assigned, t_target_dept 
    FROM public.tickets WHERE id = t_id;

    RETURN t_creator = u_id OR t_assigned = u_id OR t_target_dept = u_dept;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Função e Gatilho para criação automática de perfil
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
    is_first_user BOOLEAN;
BEGIN
    -- Verifica se este é o primeiro perfil a ser inserido no banco
    SELECT NOT EXISTS (SELECT 1 FROM public.profiles) INTO is_first_user;

    INSERT INTO public.profiles (id, name, email, role, department_id, status)
    VALUES (
        new.id,
        COALESCE(
            new.raw_user_meta_data ->> 'name', 
            new.raw_user_meta_data ->> 'full_name', 
            SPLIT_PART(new.email, '@', 1)
        ),
        new.email,
        CASE WHEN is_first_user THEN 'TI' ELSE 'colaborador' END,
        NULL,
        CASE WHEN is_first_user THEN 'approved' ELSE 'pending' END
    );
    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Função especial para criação de usuários via painel de T.I.
CREATE OR REPLACE FUNCTION public.admin_create_user(
    email TEXT,
    password TEXT,
    name TEXT,
    role TEXT,
    department_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    new_user_id UUID;
    encrypted_pw TEXT;
BEGIN
    -- Verificar se quem está chamando é do setor de T.I
    IF (SELECT public.get_user_role(auth.uid())) != 'TI' THEN
        RAISE EXCEPTION 'Apenas usuários de T.I podem criar novos usuários.';
    END IF;

    -- Criptografar a senha usando pgcrypto (compatível com o Supabase Auth)
    encrypted_pw := extensions.crypt(password, extensions.gen_salt('bf', 10));
    
    -- Gerar UUID do novo usuário
    new_user_id := gen_random_uuid();
    
    -- Inserir na tabela de autenticação auth.users
    -- Passamos strings vazias ('') para os tokens e campos de alteração de e-mail/celular
    -- Isso evita o erro de Scan do GoTrue (conector do Supabase Auth que não aceita NULL nessas colunas ao logar)
    INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at,
        is_sso_user,
        is_anonymous,
        confirmation_token,
        recovery_token,
        email_change_token_new,
        email_change_token_current,
        phone_change_token,
        email_change,
        phone_change,
        reauthentication_token
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        new_user_id,
        'authenticated',
        'authenticated',
        email,
        encrypted_pw,
        now(),
        '{"provider": "email", "providers": ["email"]}'::jsonb,
        json_build_object('name', name),
        now(),
        now(),
        false,
        false,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        ''
    );

    -- Atualizar o perfil que foi inserido automaticamente pela trigger
    UPDATE public.profiles
    SET 
        role = admin_create_user.role,
        department_id = admin_create_user.department_id,
        status = 'approved'
    WHERE id = new_user_id;

    RETURN new_user_id;
END;
$$;

-- Função especial para exclusão de usuários pelo T.I.
CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    -- Verificar se quem está chamando é do setor de T.I
    IF (SELECT public.get_user_role(auth.uid())) != 'TI' THEN
        RAISE EXCEPTION 'Apenas usuários de T.I podem excluir usuários.';
    END IF;

    -- Impedir auto-exclusão para evitar que o administrador se bloqueie fora do sistema
    IF target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Você não pode excluir o seu próprio usuário administrador.';
    END IF;

    -- Deletar da tabela de autenticação auth.users (o cascateamento excluirá o perfil de profiles)
    DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

-- -------------------------------------------------------------
-- Configurações de Segurança (Row Level Security - RLS)
-- -------------------------------------------------------------

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_comments ENABLE ROW LEVEL SECURITY;

-- Políticas para DEPARTMENTS (Setores)
CREATE POLICY "Permitir leitura de setores para autenticados" ON public.departments
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "Permitir tudo em setores apenas para TI" ON public.departments
    FOR ALL TO authenticated
    USING ( public.get_user_role(auth.uid()) = 'TI' )
    WITH CHECK ( public.get_user_role(auth.uid()) = 'TI' );

-- Políticas para PROFILES (Perfis)
CREATE POLICY "Permitir leitura de perfis para aprovados ou o próprio usuário" ON public.profiles
    FOR SELECT TO authenticated
    USING (
        id = auth.uid()
        OR public.get_user_status(auth.uid()) = 'approved'
        OR public.get_user_role(auth.uid()) = 'TI'
    );

CREATE POLICY "Permitir atualização de perfil pelo TI ou alteração do próprio nome" ON public.profiles
    FOR UPDATE TO authenticated
    USING (
        public.get_user_role(auth.uid()) = 'TI'
        OR id = auth.uid()
    )
    WITH CHECK (
        public.get_user_role(auth.uid()) = 'TI'
        OR (
            id = auth.uid()
            AND role = public.get_user_role(auth.uid())
            AND department_id IS NOT DISTINCT FROM public.get_user_dept(auth.uid())
            AND status = public.get_user_status(auth.uid())
        )
    );

-- Políticas para TICKETS (Chamados)
CREATE POLICY "Permitir leitura de chamados por criador, destinatário, apoio ou TI" ON public.tickets
    FOR SELECT TO authenticated
    USING (
        public.get_user_role(auth.uid()) = 'TI'
        OR created_by = auth.uid()
        OR assigned_to = auth.uid()
        OR target_department_id = public.get_user_dept(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.ticket_support_departments sd
            WHERE sd.ticket_id = id AND sd.department_id = public.get_user_dept(auth.uid())
        )
    );

CREATE POLICY "Permitir inserção de chamados para usuários aprovados" ON public.tickets
    FOR INSERT TO authenticated
    WITH CHECK (
        public.get_user_status(auth.uid()) = 'approved'
        AND created_by = auth.uid()
    );

CREATE POLICY "Permitir atualização de chamados por criador, destinatário, apoio ou TI" ON public.tickets
    FOR UPDATE TO authenticated
    USING (
        public.get_user_role(auth.uid()) = 'TI'
        OR created_by = auth.uid()
        OR assigned_to = auth.uid()
        OR target_department_id = public.get_user_dept(auth.uid())
    )
    WITH CHECK (
        public.get_user_role(auth.uid()) = 'TI'
        OR created_by = auth.uid()
        OR assigned_to = auth.uid()
        OR target_department_id = public.get_user_dept(auth.uid())
    );

CREATE POLICY "Permitir exclusão de chamados apenas para TI" ON public.tickets
    FOR DELETE TO authenticated
    USING ( public.get_user_role(auth.uid()) = 'TI' );

-- Políticas para TICKET_SUPPORT_DEPARTMENTS (Setores de Apoio)
ALTER TABLE public.ticket_support_departments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Leitura de setores de apoio para interessados" ON public.ticket_support_departments
    FOR SELECT TO authenticated
    USING (
        public.can_read_ticket(ticket_id, auth.uid())
    );

CREATE POLICY "Permitir inserção de setores de apoio" ON public.ticket_support_departments
    FOR INSERT TO authenticated
    WITH CHECK (
        public.can_manage_ticket_support(ticket_id, auth.uid())
    );

CREATE POLICY "Permitir remoção de setores de apoio" ON public.ticket_support_departments
    FOR DELETE TO authenticated
    USING (
        department_id = public.get_user_dept(auth.uid())
        OR public.can_manage_ticket_support(ticket_id, auth.uid())
    );

-- Políticas para TICKET_COMMENTS (Comentários/Interações)
CREATE POLICY "Permitir leitura de comentários se o usuário puder ler o chamado" ON public.ticket_comments
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.id = ticket_comments.ticket_id
        )
    );

CREATE POLICY "Permitir inserção de comentários se o usuário puder ler o chamado" ON public.ticket_comments
    FOR INSERT TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.id = ticket_comments.ticket_id
        )
    );

-- -------------------------------------------------------------
-- Configurações de Realtime e Storage (Adicionados na Fase 2)
-- -------------------------------------------------------------

-- 1. Habilitar o Realtime
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        CREATE PUBLICATION supabase_realtime;
    END IF;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tickets;
EXCEPTION
    WHEN duplicate_object OR object_not_in_prerequisite_state THEN NULL;
    WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ticket_comments;
EXCEPTION
    WHEN duplicate_object OR object_not_in_prerequisite_state THEN NULL;
    WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ticket_support_departments;
EXCEPTION
    WHEN duplicate_object OR object_not_in_prerequisite_state THEN NULL;
    WHEN OTHERS THEN NULL;
END $$;

-- 2. Criar o bucket de anexos no Storage
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ticket-attachments', 'ticket-attachments', false, 10485760, null)
ON CONFLICT (id) DO NOTHING;

-- 3. Criar políticas RLS para o Storage
CREATE POLICY "Permitir download se puder ler chamado" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'ticket-attachments'
        AND public.can_read_ticket(split_part(storage.objects.name, '/', 1)::uuid, auth.uid())
    );

DROP POLICY IF EXISTS "Permitir inserção de anexos para autenticados" ON storage.objects;
CREATE POLICY "Permitir inserção de anexos para autenticados" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'ticket-attachments'
    );

DROP POLICY IF EXISTS "Permitir exclusão pelo TI ou pelo dono" ON storage.objects;
CREATE POLICY "Permitir exclusão pelo TI ou pelo dono" ON storage.objects
    FOR DELETE TO authenticated
    USING (
        bucket_id = 'ticket-attachments'
        AND (
            public.get_user_role(auth.uid()) = 'TI'
            OR EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id::text = split_part(storage.objects.name, '/', 1)
                AND t.created_by = auth.uid()
            )
        )
    );
