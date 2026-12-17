# PIVETA PINTURAS INDUSTRIAIS
## Sistema Web de Ordem de Serviço & Controle de Estoque de Tintas

Sistema web para gestão operacional de pintura eletrostática a pó, controle de ordem de serviço, parâmetros de cura de estufa, inspeção de limpeza/pré-tratamento da superfície e controle rigoroso de estoque físico de tintas em quilogramas (KG).

---

### 🚀 Como Usar

- **Acesse:** https://ordem-servico-sigma.vercel.app/ e entre com seu usuário e senha (computador ou celular).
- **Todos veem os mesmos dados.** Tudo é gravado no banco de dados **Neon (Postgres)** da Vercel. Quando alguém lança uma OS, mexe no estoque ou cadastra um cliente, os outros aparelhos recebem a atualização sozinhos em poucos segundos (sem precisar recarregar).
- No topo aparece o selo **● Sincronizado** (verde), **● Salvando…** (amarelo) ou **● Sem conexão** (vermelho — o sistema guarda a alteração e envia assim que a internet voltar; não feche a página nesse caso).
- Se duas pessoas alterarem **o mesmo registro ao mesmo tempo**, a segunda gravação é recusada com um aviso e a tela é atualizada — nada é sobrescrito sem querer.
- **Primeiro acesso do sistema:** quando o banco está vazio, aparece a tela *Primeiro acesso* para criar o Administrador principal.
- ⚠️ O sistema **não abre mais com duplo clique em `index.html`**: ele precisa do servidor (Vercel) e do banco.

---

### 🆕 Novidades da versão 2.5 (17/12/2026)

- **Extrato por tinta:** em **Estoque Real & Relatório**, toque em uma tinta para ver só as entradas e saídas dela: compras com nota, retiradas, sobras e repinturas com o número da OS, quem lançou e o saldo depois de cada linha. Dá para filtrar (Compras, OS, Ajustes), escolher o período, exportar para Excel e imprimir. Tocar no número abre a OS. ADM e operador podem ver.
- **Nº da nota** (opcional) ao lançar entrada de tinta. Entradas antigas mostram a observação digitada na época.
- **Saldo pode ficar negativo:** se a retirada passar do saldo, o estoque fica negativo em vez de travar em zero. Assim a sobra volta certa. Saldo negativo quer dizer que falta lançar uma entrada ou conferir a pesagem.
- **Mesma OS em dois aparelhos:** as retiradas dos dois são somadas. Se os dois mudarem o mesmo campo, o segundo recebe um aviso para conferir e lançar de novo.
- **Cadastro da tinta:** salvar o cadastro não mexe mais no saldo, a não ser que o ADM mude o número; nesse caso entra no histórico como ajuste.
- **OS sem tinta não inicia**, porque o estoque não teria de onde baixar.
- O ajuste de inventário agora aceita 0 kg.

---

### Novidades da versão 2.4 (10/12/2026)

- **Iniciar OS pede a tinta retirada:** ao tocar em **Iniciar**, abre uma janela para lançar o peso que o operador pegou. Pegou mais depois? Digita o peso e toca em **+ Somar** de novo (na ficha também). Cada retirada fica com hora e nome de quem lançou; um lançamento errado pode ser apagado no ✕. Se a soma passar do saldo da tinta, aparece um aviso.
- **Concluir pede a sobra pesada:** a OS só conclui com a sobra pesada. Se não sobrou nada, toque em **Não sobrou nada (0 kg)**. Sem isso, a OS fica em produção e a ficha abre mostrando o que falta. Vale também para cada repintura.
- **Sem pergunta do WhatsApp ao concluir:** a OS conclui direto. Para avisar o cliente, use o botão verde do WhatsApp no cartão ou o menu ⋯.
- **Tintas em ordem de código** (10… pretos, 20… verdes…) no Relatório de Estoque, na lista da OS, na tela de Estoque e na movimentação manual. O painel continua mostrando primeiro as tintas mais perto de acabar.
- OS antigas continuam iguais: a retirada que já existia aparece como "lançado antes".

---

### Novidades da versão 2.3 (07/12/2026)

- **Repintura:** na ficha da OS (e no formulário completo) há o bloco **3. Repintura**. Marque "Houve repintura", pese a retirada e a sobra e escreva um motivo curto. Pode lançar até **2 repinturas**, sempre da mesma tinta da OS. O estoque baixa o **consumo total** (pintura + repintura); no histórico do estoque a repintura aparece em linha própria. O cartão da OS mostra o selo **Repintura**.
- **Folha da OS (A4):** nova tabela de repintura (retirada, sobra, consumo, motivo) com linhas em branco para escrever à mão. Continua em **1 página**.
- **Painel:** saiu a faixa de estoque baixo (celular e computador). O aviso continua no selo do botão **Tintas**, no quadro **Estoque de tintas** e no topo das outras telas.
- **Numeração das OS:** o número só sobe, mesmo que as OS sejam apagadas (o servidor guarda o maior número usado no ano). Em cada ano novo recomeça do 001. O ADM pode acertar o próximo número em **Usuários & Sistema → Numeração das OS**.
- **Etiquetas das peças:** campo **Qtd. de peças / volumes** na OS e botão **Etiquetas** (na ficha e no menu ⋯). Imprime em folha A4, 14 etiquetas de **9,9 × 3,8 cm** (padrão Pimaco A4263), com número da OS, cliente, cor, NF, data e "Peça 1/5". Dá para começar em qualquer posição da folha. Imprimir sempre em **tamanho real / 100%**.

---

### Novidades da versão 2.2 (03/12/2026)

- **Painel mais limpo:** um aviso de estoque só (faixa fina), números do dia em uma linha, **busca** por OS, cliente, NF ou RAL.
- **Cartão da OS:** amostra da cor RAL, limpeza em etiquetas (Manual / Jato / Químico ficam verdes quando feitas), quem preparou e quanto de tinta foi usado.
- **Celular:** menu fixo embaixo (Produção, Ordens, Tintas, Mais) e as colunas viram abas (Aguardando / Produção / Prontas).
- **Estoque:** a barra tem um traço no mínimo de 10 kg.
- **Folha da OS impressa (A4):** bloco **Receita da estufa** (cor + temperatura + tempo em letras grandes), pesagem, responsável e observações com linhas para preencher à mão, assinaturas com data.
- **Segurança:** o servidor grava quem fez cada movimentação de tinta e quem criou/alterou cada OS (o nome não vem mais do navegador).
- Ícones no lugar de emojis e botões maiores para uso com luva.

---

### Novidades da versão 2.1

- **Painel de Produção em colunas** (Aguardando / Em produção / Concluídas), com temperatura e tempo de cura em destaque em cada OS e barras de estoque ao lado (as tintas mais perto do mínimo aparecem primeiro).
- **Ficha da OS** (toque no cartão): no celular ocupa a tela toda, com caixas grandes de limpeza, pesagem e o saldo que vai sobrar da tinta. Botões *Salvar e iniciar* / *Salvar e concluir*.
- **Menos botões por OS**: a ação principal da etapa, *Balança* e o menu **⋯** (ficha, PDF, editar, excluir).
- **Segurança**: o servidor confere o tipo de cada campo, só aceita baixa de tinta do operador quando ela bate com o consumo lançado na OS, não deixa repetir número de OS (OS nova com número já usado recebe o próximo livre) e aumenta a espera a cada senha errada.
- **Nada se perde sem aviso**: se o servidor recusar uma gravação (alguém mexeu no mesmo registro), o Painel mostra a lista do que não foi salvo para lançar de novo.
- Tirar ou trocar a tinta de uma OS devolve o consumo ao estoque; CSV exportado protegido para o Excel.

---

### 🗄️ Configurar o Banco de Dados Neon na Vercel (uma única vez)

1. Envie para o GitHub **todos** os arquivos desta pasta, inclusive as pastas `api/` e `lib/` e o arquivo `package.json` (use o `PUBLICAR_GITHUB.bat` ou o upload pelo site do GitHub).
2. Na Vercel, abra o projeto → aba **Storage** → **Create Database** → escolha **Neon (Postgres)** → crie (plano Free serve) → **Connect Project** e marque o projeto do sistema de OS.
   A Vercel cria sozinha a variável `DATABASE_URL` (e `POSTGRES_URL`).
3. Vá em **Deployments** → no último deploy, **⋯ → Redeploy** (necessário para o projeto enxergar a variável nova).
4. Abra o site: aparece **Primeiro acesso**. Crie o Administrador. As tabelas são criadas automaticamente.
5. *(Opcional, recomendado)* Em **Settings → Environment Variables** crie `SESSION_SECRET` com um texto longo e aleatório (assim as sessões não dependem da URL do banco). Se trocar esse valor, todos precisam entrar de novo.

**Trazer os dados que já estavam no navegador:** em *Usuários & Sistema* (como ADM) aparece o aviso **"Dados antigos encontrados neste aparelho"** no aparelho onde os dados foram lançados — clique em *Enviar dados deste aparelho para o banco*. Ou use **Restaurar Backup** com um JSON exportado antes. (Atenção: restaurar **substitui** os dados atuais; usuários não são alterados.)

**Custo/consumo:** o plano Free do Neon basta para uso de escritório. Para economizar, a tela só consulta atualizações enquanto está aberta, visível e em uso (pausa após ~3 min sem toque/teclado).

---

### 📋 Atendimento Completo aos Requisitos Solicitados

| Nº | Requisito Solicitado | Onde Encontrar & Como Funciona |
|---|---|---|
| **1** | **Gera Ordem de Serviço Simples e Objetiva** | Botão dourado **"+ Nova Ordem de Serviço"** no topo. Numeração automática sequencial (ex: `OS-2026-001`, `OS-2026-002`), campos limpos e objetivos. |
| **2** | **Menu de Ferramentas & Painel Inicial Visível com as OS** | Menu lateral esquerdo completo (Painel Inicial, Ordens de Serviço, Estoque de Tintas, Clientes, Relatório Real, Configurações). O Painel Inicial exibe cards de métricas (KPIs) e a lista imediata das OS em andamento com ações rápidas. |
| **3** | **Cadastro de Clientes** | Módulo de Clientes com Razão Social, CNPJ/CPF, Contato, Telefone, E-mail e Cidade. Os clientes aparecem automaticamente no seletor da Nova OS. |
| **4** | **Número da OS, NF, Cliente, Cor, Data de Entrada, Temperatura e Tempo de Cura Super Visíveis** | Bloco de Parâmetros de Cura da Estufa com **fundo amarelo e tipografia gigante** (`200 °C` e `15 MIN`), alerta de não retirar peças antes do tempo, além de todos os dados cadastrais obrigatórios. |
| **5** | **Controle de Limpeza e Pré-tratamento com Checkboxes e Nome do Colaborador** | Seção com caixas assinaláveis para **Limpeza Manual**, **Jateamento** e **Banho Químico**, campo de texto para o **Colaborador Responsável** (ex: Carlos Eduardo) e **Data/Hora da Limpeza**. |
| **6** | **Lançar Quantidade de Tinta em KG (Retirada, Devolução/Sobra e Consumo Líquido)** | Apontamento na balança com cálculo automático instantâneo: `Consumo Líquido = Retirada - Devolução`. O estoque da respectiva tinta é deduzido em tempo real com histórico rastreável. |
| **7** | **Aviso de Estoque Baixo a 10 kg** | Regra configurada a `10.0 kg`. Quando qualquer tinta atinge ou fica abaixo de 10 kg: exibe **alerta vermelho pulsante** no topo da tela, badge vermelho no menu lateral e destaque em vermelho na listagem. |
| **8** | **Login para ADM e Usuários** | Tela de login com usuário e senha. O ADM cria usuários, redefine senhas e controla o estoque; o Operador emite OS, aponta a balança e imprime. Senhas provisórias são trocadas no primeiro acesso. |
| **9** | **Gerar PDF para Impressão da OS para Produção** | Botão **"PDF"** / **"🖨️ Imprimir OS / Salvar PDF"**. Formata o documento **exatamente igual ao modelo oficial da Piveta Pinturas** em folha A4 vertical para envio à fábrica. |
| **10** | **Relatório de Estoque de Tinta Real** | Aba exclusiva com saldo físico real de cada tinta (código RAL, tipo, acabamento, lote, entradas e consumo em OS). Botão para **Imprimir Relatório** e **Exportar Planilha Excel (CSV)**. |
| **11** | **Movimentar o Estoque Apenas ADM** | Bloqueio de segurança: entradas de compra por Nota Fiscal, ajustes de inventário e saídas manuais exigem privilégio de **Administrador**. Usuários operadores recebem aviso de acesso negado caso tentem alterar saldos diretamente. |

---

### 👥 Usuários e Senhas

- Perfis: **Administrador (ADM)** e **Operador de Produção**.
- O ADM cadastra novos usuários em **Usuários & Sistema**. Todo usuário novo (ou com senha provisória) é obrigado a **trocar a senha no primeiro acesso**.
- As senhas provisórias de instalação são repassadas pelo responsável e **não ficam neste arquivo**.
- Em **Usuários & Sistema** o ADM também edita os dados da empresa que saem no cabeçalho da OS impressa.

---

### 💾 Backup e Segurança
- Na aba **"Usuários & Sistema"** (somente ADM): **Exportar Backup (JSON)** salva uma cópia de OS, tintas, clientes, movimentações e dados da empresa; **Restaurar Backup** carrega esse arquivo (substitui os dados atuais). Faça um backup de tempos em tempos.
- O Neon também mantém histórico do banco (restauração pelo painel do Neon, conforme o plano).
- Senhas são guardadas **criptografadas (scrypt)** no servidor; a sessão usa cookie protegido (HttpOnly). As permissões (ADM x Operador) são verificadas **no servidor**, não só na tela.
- O Operador consegue: emitir/editar OS, cadastrar clientes e baixar tinta pela OS. Todo o resto (cadastro de tintas, entradas/ajustes de estoque, exclusões, dados da empresa, usuários, backup) é só do ADM.
