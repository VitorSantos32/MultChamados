# 🎫 Portal de Chamados - MultCaixa

Um sistema de portal de chamados e suporte interno corporativo, moderno, responsivo e com atualizações em tempo real. Desenvolvido para centralizar o atendimento de chamados entre colaboradores e setores de apoio da empresa.

## 🚀 Tecnologias Utilizadas

- **Frontend**: HTML5, Vanilla CSS (estilo moderno com efeito Glassmorphism), Vanilla JavaScript (ES6 Modules).
- **Backend & Banco de Dados**: Supabase (Autenticação, Database PostgreSQL com Row Level Security, Realtime WebSockets e Storage para anexos).
- **Gráficos**: Chart.js (Métricas de conformidade de SLA e volumes de chamados).
- **Ícones**: Bootstrap Icons.

---

## 🎨 Principais Recursos

1.  **Central de Blocos (Portal Hub)**: Interface limpa e intuitiva baseada em cartões interativos que mudam de acordo com as permissões de acesso do usuário.
2.  **Setores de Apoio (Colaboração)**: Múltiplos setores podem cooperar no mesmo chamado. Os técnicos de apoio visualizam e interagem com os chamados na fila do seu setor e podem optar por "Sair do chamado" quando concluírem a ajuda.
3.  **Chat e Histórico**: Interação em tempo real via WebSockets para troca de mensagens e envio de anexos nas bolhas do chat.
4.  **SLAs Dinâmicos**: Prazos de resolução calculados por prioridade (Baixa, Média, Alta, Urgente) com contagem regressiva e alertas visuais de atraso.
5.  **Notificações Inteligentes**:
    *   Sons de bipe duplo (D5 e A5) para novos chamados e bipe simples (G5) para mensagens.
    *   Notificações nativas do sistema (Desktop Notifications) enviadas mesmo com a aba inativa ou em segundo plano.
    *   Badge vermelho de **"Nova Mensagem"** atualizado em tempo real nos cards.
6.  **Painel de Métricas**: Indicadores rápidos de conformidade de prazos, tempo de resolução e gráficos interativos (exclusivo para T.I).

---

## ⚙️ Instalação e Configuração

### 1. Banco de Dados (Supabase)
Importe o script [schema.sql](schema.sql) no editor SQL do seu projeto no Supabase. Ele irá criar:
- As tabelas (`departments`, `profiles`, `tickets`, `ticket_comments`, `ticket_support_departments`).
- Os gatilhos e funções automáticas de criação e exclusão de perfil de usuário.
- As políticas de segurança **RLS** otimizadas sem recursão infinita.
- A inscrição no canal do realtime.
- O bucket `ticket-attachments` no Storage.

### 2. Configuração do Frontend
Atualize o arquivo [config.js](config.js) com as credenciais do seu projeto do Supabase:
```javascript
const SUPABASE_URL = "https://SEU_PROJETO.supabase.co";
const SUPABASE_ANON_KEY = "SUA_CHAVE_ANON_PUBLIC";
```

### 3. Rodando Localmente
Você pode iniciar um servidor web local simples a partir da pasta raiz do projeto. Exemplo usando Python:
```bash
python -m http.server 8000
```
Depois, basta acessar `http://localhost:8000` no seu navegador.

---

## 🔒 Segurança (RLS)

O sistema conta com políticas rígidas de segurança por linha de banco de dados (RLS):
- Colaboradores comuns só visualizam chamados abertos por eles ou que tenham seu setor envolvido (como principal ou apoio).
- Membros de um setor específico visualizam chamados abertos para a sua equipe.
- Integrantes do setor de **T.I** possuem privilégios administrativos para monitoramento global, aprovação de contas de funcionários e cadastro de setores.
