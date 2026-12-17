# Gestão Financeira — Pessoal, MEI ou Integrado

Aplicação web (React + Supabase) para controlar entradas e saídas, importar extratos bancários (OFX/CSV), projetar o saldo, criar metas e receber sugestões de onde guardar ou investir.

## Funcionalidades

- **Login e senha** (Supabase Auth): cadastro com confirmação por e-mail, recuperação e troca de senha, e senha forte obrigatória.
- **Proteção dos dados:** Row Level Security no banco, ou seja, cada usuário só lê e grava os próprios dados, mesmo que alguém tente acessar a API diretamente.
- **Modo de uso:** Pessoal, MEI ou **Ambos integrados**, com uma chave para alternar entre Pessoal, MEI e a visão consolidada.
- **Importação de extratos OFX, CSV e PDF** (PDF com revisão linha a linha e suporte a senha): detecta o formato brasileiro (`1.234,56`, `31/12/2026`) e a codificação usada pelos bancos. Reimportar o mesmo arquivo não duplica lançamentos.
- **Categorização automática** por palavras-chave (iFood → Alimentação, DAS → Impostos MEI etc.), com ajuste manual.
- **Pró-labore e retirada** são marcados como transferência e não contam duas vezes na visão integrada.
- **Painel:** saldo, entradas e saídas do mês, gráfico de 12 meses e gastos por categoria.
- **MEI:** acompanhamento do faturamento anual em relação ao limite (configurável).
- **Planejamento:** projeção de 24 meses, simulador ("e se eu ganhar ou cortar X"), metas com cálculo de viabilidade e sugestões de investimento por etapa (reserva de emergência primeiro, depois prazos maiores).

## Investimentos
- Cadastre cada cofrinho/caixinha, CDB, LCI/LCA, Tesouro, poupança ou renda variável com instituição, taxa e liquidez.
- Registre aportes e resgates; use **Atualizar saldo** com o valor que o banco mostra: a diferença vira rendimento.
- O app mostra rendimento acumulado, estimativa mensal bruta e líquida (IR regressivo), evolução, distribuição por instituição e quanto da reserva de emergência está coberto.
- Transferências para cofrinhos (categoria Investimentos/Resgate de investimento) não contam como gasto nem como renda.
- **Projeto criado antes desta versão:** rode `supabase/atualizacao.sql` no SQL Editor (pode rodar mais de uma vez).

## Dívidas e cartões
- Cartões: limite, dias de fechamento/vencimento, fatura aberta, fatura fechada e parcelas futuras, com uso do limite.
- Empréstimos, financiamentos, acordos e dívidas negativadas: saldo devedor, parcelas, juros e previsão de quitação.
- Comprometimento da renda, score informado manualmente e plano de quitação (maior juros ou menor dívida primeiro) com simulação de valor extra.

## Orçamento e projeção
- Gastos fixos x variáveis por categoria (clique para alternar) e detecção de gastos recorrentes (contas e assinaturas).
- Projeção dos próximos 6 meses com o fim de cada parcela de dívida.
- Onde economizar: delivery, corridas, tarifas, assinaturas, uso do VA/VR e maiores categorias variáveis, com botão para simular a economia.
- Contas de vale-alimentação e vale-refeição, separadas do saldo em conta.

## Instalação

### 1. Supabase
1. Crie um projeto em https://supabase.com.
2. Em **SQL Editor**, cole e rode o arquivo `supabase/schema.sql`.
3. Em **Authentication → URL Configuration**, coloque a URL do site (ex.: `http://localhost:5173` no desenvolvimento).
4. Em **Project Settings → API**, copie a `Project URL` e a `anon public key`.

### 2. Aplicação
```bash
cp .env.example .env      # preencha com a URL e a anon key
npm install
npm run dev               # abre em http://localhost:5173
```

Build de produção: `npm run build`. A pasta `dist/` pode ir para Vercel, Netlify ou qualquer hospedagem estática. Configure as mesmas variáveis `VITE_*` lá e faça todas as rotas apontarem para `index.html` (SPA).

## Como exportar o extrato no banco
No app ou internet banking, procure **Extrato → Exportar** e escolha **OFX** (ou "Money/Quicken"). Se o banco só oferecer CSV, a tela de importação permite escolher qual coluna é a data, a descrição e o valor.

## Segurança
- A `anon key` é pública por natureza; quem protege os dados são as políticas RLS do `schema.sql`. Nunca coloque a `service_role key` no front-end.
- Ative a confirmação de e-mail no Supabase (vem ativada por padrão). Se quiser, ative também a proteção contra senhas vazadas e o CAPTCHA em **Authentication → Settings**.

## Conexão automática com bancos (futuro)
Esta versão usa importação de arquivos, que não tem custo. Para sincronizar os bancos automaticamente via Open Finance, é preciso um agregador autorizado (Pluggy ou Belvo). A integração entraria como uma Edge Function do Supabase que grava na mesma tabela `transactions`, usando `external_id` para não duplicar lançamentos.

## Estrutura
```
supabase/schema.sql      tabelas, RLS, trigger de novo usuário e categorias padrão
src/lib/importers.ts     leitura de OFX e CSV
src/lib/finance.ts       médias, projeção, metas e sugestões
src/lib/store.tsx        sessão e dados do usuário
src/pages/               Login, Onboarding, Painel, Transações, Importar, Contas, Planejamento, Configurações
```

> As sugestões do app são educativas e baseadas em regras gerais. Não constituem recomendação de investimento.
