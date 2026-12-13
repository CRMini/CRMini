# Planejamento da evolução do CRMini para uma arquitetura Cloud e multiusuário

## 1. Contexto

O CRMini é uma aplicação desktop que atualmente utiliza SQLite como banco de dados local.

## Direção de produto validada pelo usuário

As definições abaixo registram requisitos e direção para o planejamento; não determinam por si só uma arquitetura ou implementação:

- O modo desktop permanece sem login, com SQLite local isolado. O modo cloud é autenticado e permite colaboração dentro de uma empresa.
- A pessoa que criar a primeira empresa será seu único administrador inicial. Não há venda ou planos neste momento. O cadastro da primeira empresa ficará habilitado temporariamente apenas para permitir a criação dessa primeira empresa; o mecanismo operacional para habilitá-lo e encerrá-lo continua em aberto.
- O administrador adicionará pessoas por convite enviado por e-mail, para que acessem e configurem uma senha. O formato e o escopo exatos do convite ainda precisam ser definidos.
- No futuro, uma pessoa poderá pertencer a mais de uma empresa. A experiência de seleção e troca de empresa fica adiada, não sendo requisito imediato. O bloqueio de um membro pelo administrador se aplica somente à associação daquela empresa, não à conta global.
- Ao optar pelo modo cloud, o usuário deseja migrar os dados locais para a nuvem. Também deseja, futuramente, poder baixar dados cloud para SQLite, mas isso não é prioritário nem imediato. O fluxo de migração, inclusive tratamento de conflitos e dados divergentes, permanece em aberto.
- A execução local de toda a estrutura cloud é requisito, incluindo simulação de autenticação com serviços locais.
- A direção de infraestrutura pretendida é Azure Container Apps para execução da aplicação/backend e Supabase para banco de dados e autenticação. Isso expressa uma intenção de produto, não uma decisão final de implementação; avaliar compatibilidade e responsabilidades antes de recomendar a arquitetura.

O objetivo é evoluir o produto para permitir que diferentes usuários, utilizando computadores distintos, possam acessar e interagir com os mesmos dados de maneira segura, consistente e colaborativa.

Pretende-se utilizar o Supabase como principal fornecedor de infraestrutura cloud, avaliando o uso dos seguintes serviços:

- Supabase PostgreSQL;
- Supabase Auth;
- Supabase Storage;
- Row Level Security (RLS);
- Supabase Realtime;
- Supabase Edge Functions, quando necessário.

No futuro, pretende-se disponibilizar também uma versão web do CRMini, possivelmente utilizando Next.js, que deverá compartilhar os mesmos dados, usuários, permissões e regras de negócio da aplicação desktop.

A arquitetura proposta deverá considerar essa evolução futura, mas sem introduzir complexidade desnecessária na implementação atual.

## 2. Objetivo desta atividade

Realize uma análise aprofundada do código-fonte, da arquitetura, do modelo de dados e das funcionalidades existentes no CRMini.

Com base nessa análise, elabore uma proposta técnica e um plano incremental de implementação para transformar a aplicação atual em uma solução cloud, colaborativa e multiusuário.

**Esta atividade é exclusivamente de análise e planejamento. Não implemente nenhuma funcionalidade.**

Não altere código-fonte, dependências, configurações, migrations, estrutura de diretórios ou comportamento da aplicação.

Caso seja necessário registrar o resultado em arquivos Markdown, utilize exclusivamente a estrutura de documentação existente no projeto. Caso não exista uma estrutura apropriada, apresente a proposta na resposta sem criar arquivos.

Não assuma que as sugestões deste documento representam decisões arquiteturais definitivas. Utilize o conhecimento obtido pela análise do projeto para questionar, complementar ou substituir essas sugestões quando houver alternativas mais adequadas.

## 3. Princípios e prioridades

A proposta deverá considerar, nesta ordem de prioridade:

1. Segurança e isolamento dos dados.
2. Preservação das funcionalidades existentes.
3. Simplicidade de implementação e manutenção.
4. Consistência dos dados em um ambiente multiusuário.
5. Redução do esforço de desenvolvimento e refatoração.
6. Baixo custo operacional e de infraestrutura.
7. Facilidade de evolução incremental.
8. Preparação para uma futura versão web.
9. Redução de dependências desnecessárias de fornecedores.
10. Adequação da arquitetura à complexidade real do produto.

Evite introduzir padrões arquiteturais, abstrações, serviços ou componentes que não apresentem benefícios concretos para o contexto atual.

Não proponha uma reescrita completa da aplicação sem evidências de que essa abordagem seja mais simples ou vantajosa do que evoluir a implementação existente.

## 4. Análise da aplicação existente

Antes de propor qualquer solução, investigue:

- Arquitetura atual da aplicação.
- Tecnologias, frameworks e bibliotecas utilizados.
- Organização dos módulos e responsabilidades.
- Comunicação entre os processos main e renderer do Electron.
- Implementação da camada de persistência.
- Biblioteca ou ORM utilizado para acessar o SQLite.
- Modelo de dados, entidades e relacionamentos.
- Estratégia atual de migrations.
- Geração de identificadores.
- Uso de transações.
- Queries e funcionalidades dependentes de características específicas do SQLite.
- Regras de negócio implementadas na aplicação e no banco.
- Gerenciamento de estado e atualização da interface.
- Armazenamento de imagens, documentos e outros arquivos.
- Configurações locais e preferências do usuário.
- Mecanismos existentes de autenticação ou identificação de usuários.
- Estratégia de testes.
- Integrações externas e funcionalidades dependentes do ambiente desktop.
- Acoplamentos que possam dificultar a evolução para uma arquitetura cloud.

Identifique quais componentes podem ser reaproveitados integralmente, quais precisam de adaptações e quais eventualmente precisam ser substituídos.

Fundamente as conclusões em evidências do código existente, referenciando arquivos, classes, funções, módulos e dependências relevantes.

Não invente características da aplicação que não tenham sido identificadas no código.

## 5. Avaliação das estratégias de persistência

A manutenção do SQLite não é um requisito obrigatório.

A motivação para manter o SQLite é exclusivamente aproveitar o que já está implementado e reduzir o esforço necessário para evoluir a aplicação.

O funcionamento offline pode ser considerado um benefício adicional, mas não é um requisito funcional obrigatório neste momento.

Avalie, no mínimo, as seguintes alternativas.

### Alternativa A — SQLite com sincronização bidirecional

Manter o SQLite como banco local e sincronizar os dados com o PostgreSQL do Supabase.

Avalie:

- Reaproveitamento da persistência atual.
- Necessidade de um mecanismo de sincronização.
- Sincronização inicial e incremental.
- Propagação de inclusões, alterações e exclusões.
- Identificação de registros entre diferentes dispositivos.
- Concorrência entre usuários.
- Detecção e resolução de conflitos.
- Idempotência.
- Ordenação de operações.
- Consistência transacional.
- Recuperação após falhas.
- Revogação de acesso a dados previamente sincronizados.
- Segurança dos dados armazenados localmente.
- Complexidade de desenvolvimento, testes e manutenção.
- Custos adicionais de infraestrutura.

Avalie a viabilidade de utilizar soluções existentes, como PowerSync, em vez de desenvolver um mecanismo de sincronização próprio.

Verifique a compatibilidade dessas soluções com as bibliotecas, o runtime e a arquitetura efetivamente utilizados no CRMini.

Não assuma que o Supabase Realtime, isoladamente, seja suficiente para implementar uma sincronização bidirecional confiável.

### Alternativa B — Supabase como única fonte de dados

Substituir a persistência local de dados de negócio pelo PostgreSQL do Supabase, acessado através das APIs e SDKs disponibilizados pelo serviço.

Avalie:

- Esforço necessário para substituir a implementação atual dos repositórios ou mecanismos de persistência.
- Reaproveitamento das regras de negócio existentes.
- Adaptação das queries e transações.
- Impacto na experiência do usuário.
- Latência das operações.
- Necessidade de conectividade.
- Tratamento de indisponibilidade do serviço.
- Atualização dos dados na interface quando outro usuário realizar alterações.
- Utilização do Supabase Realtime.
- Segurança e autorização.
- Impacto na futura versão web.
- Complexidade de desenvolvimento e manutenção.

Considere que o SQLite ainda poderá ser utilizado exclusivamente para configurações locais, cache ou funcionalidades específicas do desktop, sem necessariamente replicar os dados de negócio.

### Alternativa C — Supabase como fonte principal com cache local

Utilizar o Supabase como fonte oficial dos dados e manter algum mecanismo de armazenamento local para melhorar a experiência de utilização.

Avalie a possibilidade de manter o SQLite como cache descartável ou reconstruível, sem implementar uma sincronização bidirecional completa.

Considere:

- Estratégias de invalidação de cache.
- Atualização incremental.
- Consistência dos dados.
- Tratamento de dados desatualizados.
- Reaproveitamento da implementação existente.
- Segurança e isolamento do cache.
- Comportamento em caso de perda de conectividade.

### Comparação das alternativas

Elabore uma matriz comparativa considerando:

- Esforço inicial de implementação.
- Quantidade de código reaproveitado.
- Complexidade arquitetural.
- Complexidade operacional.
- Segurança.
- Consistência dos dados.
- Concorrência.
- Performance.
- Dependência de conectividade.
- Capacidade de colaboração.
- Custo de infraestrutura.
- Custo de manutenção.
- Facilidade de testes.
- Compatibilidade com a futura versão web.
- Riscos técnicos.
- Dependência de fornecedores.

Recomende a alternativa que apresente o melhor equilíbrio para o CRMini.

**Não recomende manter o SQLite apenas porque ele já existe.**

Caso substituir a persistência atual pelo Supabase seja mais simples do que manter uma arquitetura de sincronização, essa alternativa deverá ser priorizada.

## 6. Autenticação

Planeje a autenticação do modo cloud, considerando Supabase Auth como direção pretendida, sujeita à avaliação técnica. O modo desktop local permanece sem login.

Avalie:

- Cadastro de usuários.
- Cadastro temporário da primeira empresa, restrito à criação inicial; mecanismo operacional para habilitar e encerrar esse cadastro ainda em aberto.
- Login com e-mail e senha.
- Confirmação de e-mail.
- Recuperação de senha.
- Login social, quando pertinente.
- Gerenciamento de sessões.
- Renovação de access tokens.
- Armazenamento seguro de refresh tokens.
- Logout.
- Expiração e revogação de sessões.
- Autenticação em múltiplos dispositivos.
- Comportamento da aplicação quando uma sessão expirar.
- Comportamento quando um usuário perder acesso a uma organização.
- Necessidade de autenticação multifator.
- Configuração de serviços de envio de e-mails.

Considere as particularidades de autenticação em aplicações Electron, incluindo fluxos OAuth com navegador externo, PKCE e mecanismos seguros de retorno à aplicação, caso sejam necessários.

Avalie onde o client do Supabase deverá ser instanciado e como as credenciais e sessões deverão ser gerenciadas entre os processos main e renderer.

A solução não deverá depender de credenciais administrativas distribuídas junto com a aplicação desktop.

Nunca considere a inclusão de:

- Service role keys;
- Secret keys;
- Credenciais administrativas do PostgreSQL;
- Connection strings privilegiadas;
- Segredos de integrações externas.

A aplicação desktop deve ser considerada um ambiente não confiável do ponto de vista do servidor.

A publishable key do Supabase poderá ser distribuída junto com a aplicação, desde que as permissões e políticas de acesso sejam corretamente configuradas.

## 7. Gestão de usuários e modelo multi-tenant

Planeje um modelo que permita que diferentes pessoas tenham acesso aos mesmos dados de negócio.

Considere a possibilidade de organizar os dados em workspaces ou organizações.

Um usuário poderá, caso faça sentido para o produto, participar de mais de uma organização.

Avalie um modelo conceitual semelhante a:

- `users`: informações de perfil dos usuários da aplicação.
- `workspaces`: organizações ou espaços de trabalho.
- `workspace_members`: relacionamento entre usuários e organizações.
- `workspace_invitations`: convites para participação em organizações.
- `roles`: papéis disponíveis.
- `permissions`: permissões, caso sejam necessárias.

Essas entidades são sugestões conceituais e não representam uma definição obrigatória do modelo de dados.

Avalie se um modelo simples de papéis fixos seria suficiente para a primeira versão, evitando implementar prematuramente um sistema complexo de permissões customizáveis.

Considere inicialmente papéis como:

- Owner;
- Administrator;
- Member;
- Viewer, caso exista uma necessidade concreta.

Planeje os seguintes fluxos:

- Cadastro de um novo usuário.
- Criação de uma organização.
- Associação do primeiro usuário como proprietário.
- Convite de novos membros.
- Convite enviado ao e-mail para acesso e configuração de senha; formato e escopo do convite ainda em aberto.
- Aceitação, expiração e cancelamento de convites.
- Associação de usuários já existentes a novas organizações.
- Alteração de papéis.
- Remoção de membros.
- Transferência de propriedade.
- Seleção da organização ativa.
- Desativação e exclusão de contas.
- Exclusão de organizações.
- Recuperação de acesso.
- Prevenção da remoção acidental do último proprietário.

Como requisito de produto, o primeiro criador da empresa é o único administrador inicial. Um bloqueio de membro deve afetar apenas a associação à empresa, nunca bloquear globalmente a conta. A experiência de seleção/troca entre empresas fica adiada; não detalhar como fluxo da primeira entrega sem nova validação.

Diferencie claramente:

- Identidade e autenticação.
- Perfil do usuário.
- Associação a uma organização.
- Autorização.
- Propriedade dos dados de negócio.

Os dados de uma organização não devem depender exclusivamente da conta de um usuário individual.

Avalie também quais informações e funcionalidades devem permanecer pessoais e quais devem ser compartilhadas entre os membros da organização.

Não assuma que todos os dados atualmente armazenados no SQLite devam ser compartilhados.

Identifique, com base nas funcionalidades existentes, quais dados pertencem:

- Ao dispositivo.
- Ao usuário.
- À organização.
- À aplicação como um todo.

## 8. Autorização e segurança dos dados

Planeje a utilização de Row Level Security do PostgreSQL para garantir o isolamento entre organizações e usuários.

A segurança não deverá depender exclusivamente de validações realizadas no Electron ou na futura aplicação web.

Avalie:

- Políticas RLS para leitura, criação, alteração e exclusão.
- Verificação de associação do usuário à organização.
- Verificação de papéis e permissões.
- Restrições sobre alterações de propriedade.
- Prevenção de elevação de privilégios.
- Proteção das tabelas de membros e convites.
- Prevenção de acesso a dados de outras organizações.
- Proteção contra manipulação de identificadores enviados pelo cliente.
- Permissões de acesso a funções RPC.
- Segurança de views e funções PostgreSQL.
- Utilização segura de funções `SECURITY DEFINER`, caso necessárias.
- Revogação de acesso após remoção de membros.
- Auditoria de operações relevantes.
- Exposição de tabelas através da Data API.
- Segurança das operações realizadas através do Supabase Realtime.
- Proteção de dados pessoais e requisitos aplicáveis da LGPD.

Considere a utilização de `workspace_id` nas entidades de negócio, quando apropriado.

Avalie a necessidade de constraints e relacionamentos que impeçam referências entre entidades pertencentes a organizações diferentes.

Identifique operações que não podem ser executadas com segurança exclusivamente através de CRUD direto e que necessitam de:

- Funções PostgreSQL;
- RPCs;
- Supabase Edge Functions;
- Um backend intermediário.

Não introduza um backend próprio caso os recursos do Supabase sejam suficientes.

Apresente uma proposta conceitual das políticas RLS e dos cenários de testes necessários para comprovar o isolamento dos dados.

## 9. Concorrência e colaboração

Independentemente da estratégia de persistência escolhida, a aplicação deverá permitir que múltiplos usuários interajam simultaneamente com os mesmos dados.

Avalie:

- Alterações concorrentes no mesmo registro.
- Atualização da interface após alterações realizadas por outros usuários.
- Prevenção de perda silenciosa de atualizações.
- Optimistic concurrency control.
- Versionamento de registros.
- Restrições de unicidade.
- Transações envolvendo múltiplas entidades.
- Operações idempotentes.
- Repetição de requisições após falhas.
- Consistência de regras de negócio.
- Exclusão de registros utilizados por outros usuários.
- Tratamento de conflitos na interface.

Avalie a utilização do Supabase Realtime para notificar as aplicações sobre alterações relevantes.

Determine quais funcionalidades realmente precisam de atualização em tempo real e quais podem utilizar mecanismos mais simples, como atualização após operações ou recarregamento periódico.

Evite introduzir complexidade de sincronização quando mecanismos convencionais de concorrência e atualização de dados forem suficientes.

## 10. Armazenamento de imagens e arquivos

Analise como o CRMini atualmente armazena imagens, documentos e outros arquivos.

Planeje a utilização do Supabase Storage quando for necessário compartilhar esses arquivos entre diferentes usuários e dispositivos.

Considere:

- Buckets privados.
- Organização dos arquivos por workspace.
- Políticas de acesso integradas ao Supabase Auth.
- Upload e download seguros.
- URLs assinadas temporárias.
- Armazenamento de metadados no PostgreSQL.
- Compressão e redimensionamento de imagens.
- Cache local de arquivos.
- Migração dos arquivos existentes.
- Limites de armazenamento por organização.
- Validação de tamanho e tipo de arquivo.
- Exclusão de arquivos órfãos.
- Consistência entre arquivos e registros do banco.
- Segurança de arquivos potencialmente maliciosos.
- Custos de armazenamento e transferência.

Avalie a possibilidade futura de utilizar outros provedores, como Cloudflare R2, caso existam vantagens econômicas relevantes.

Priorize o Supabase Storage inicialmente caso sua integração simplifique a implementação.

## 11. Migração dos dados existentes

Elabore uma estratégia para migrar os dados atualmente armazenados no SQLite para a arquitetura proposta.

O modo cloud deve oferecer migração dos dados locais quando a pessoa optar por utilizá-lo. A direção futura também contempla baixar dados cloud para SQLite, sem prioridade para a primeira entrega. Mecanismo, escopo, conflitos entre bancos locais e cloud, e eventual reconciliação permanecem decisões em aberto; não presumir sincronização bidirecional.

Considere:

- Mapeamento entre o schema SQLite e o PostgreSQL.
- Diferenças de tipos de dados.
- Conversão de identificadores, caso necessária.
- Preservação dos relacionamentos.
- Preservação das informações existentes.
- Associação dos dados a um usuário ou workspace.
- Migração de imagens e arquivos.
- Validação da integridade dos dados.
- Importações parciais.
- Retentativas.
- Idempotência da importação.
- Prevenção de duplicidade.
- Recuperação após falhas.
- Backup antes da migração.
- Estratégia de rollback.

Considere o cenário em que dois usuários já possuam instalações independentes do CRMini, com bancos SQLite diferentes, e desejem passar a utilizar uma mesma organização.

Avalie como lidar com possíveis registros duplicados ou conflitantes nesse cenário.

Determine se esse fluxo precisa ser suportado na primeira versão ou se pode ser tratado posteriormente.

Não proponha a exclusão automática dos dados locais antes da confirmação de que a migração foi concluída com sucesso.

## 12. Preparação para a futura versão web

A arquitetura deverá permitir que uma futura aplicação web utilize a mesma infraestrutura e os mesmos dados da aplicação desktop.

Avalie:

- Reaproveitamento das entidades de domínio.
- Reaproveitamento das regras de negócio.
- Reaproveitamento dos casos de uso.
- Compartilhamento de contratos e validações.
- Compartilhamento de componentes de interface, quando viável.
- Abstração de funcionalidades específicas do Electron.
- Compatibilidade com Next.js.
- Autenticação compartilhada entre plataformas.
- Reutilização das políticas RLS.
- Reutilização das APIs e funções do Supabase.
- Estratégia de organização dos repositórios.
- Viabilidade de utilizar um monorepo.

Não realize uma reestruturação arquitetural apenas para antecipar uma versão web que ainda não será implementada.

Identifique quais decisões precisam ser tomadas agora para evitar retrabalho futuro e quais podem ser adiadas.

## 13. Infraestrutura e custos

Considere que o CRMini deverá começar com o menor custo operacional possível.

Avalie a viabilidade de utilizar inicialmente o plano gratuito do Supabase.

Investigue os limites atuais relacionados a:

- PostgreSQL.
- Supabase Auth.
- Storage.
- Realtime.
- Edge Functions.
- Transferência de dados.
- Conexões simultâneas.
- Backups.
- Suspensão de projetos por inatividade.

Caso sejam propostas ferramentas adicionais de sincronização, avalie seus respectivos custos e limites.

Considere também:

- Separação de ambientes de desenvolvimento, homologação e produção.
- Desenvolvimento local com Supabase CLI.
- Execução local de toda a estrutura cloud, inclusive simulação de autenticação usando serviços locais, é requisito.
- Versionamento das migrations.
- Versionamento das políticas RLS.
- Estratégia de CI/CD.
- Gerenciamento de configurações e segredos.
- Monitoramento de consumo.
- Observabilidade.
- Backup e recuperação de dados.
- Evolução para planos pagos.

Quando houver acesso à documentação oficial, verifique as funcionalidades, limitações, preços e compatibilidade das tecnologias propostas.

Não invente valores ou limites. Identifique explicitamente informações que não puderem ser verificadas.

## 14. Estratégia de testes

Proponha uma estratégia de testes adequada à arquitetura recomendada.

Considere:

- Testes unitários.
- Testes de integração.
- Testes de migrations.
- Testes de autenticação.
- Testes de autorização.
- Testes de políticas RLS.
- Testes de isolamento entre organizações.
- Testes de concorrência.
- Testes de revogação de acesso.
- Testes de convites e gestão de membros.
- Testes de migração de dados existentes.
- Testes de armazenamento de arquivos.
- Testes de indisponibilidade do Supabase.
- Testes de recuperação após falhas.
- Testes de regressão das funcionalidades existentes.
- Testes end-to-end utilizando múltiplos usuários.

Caso seja recomendada a sincronização com SQLite, inclua também testes de:

- Sincronização inicial.
- Sincronização incremental.
- Operações concorrentes.
- Conflitos.
- Exclusões.
- Duplicidade.
- Interrupções durante a sincronização.
- Reconexão.
- Revogação de acesso a dados locais.

Identifique os cenários críticos que deverão ser automatizados antes da disponibilização da funcionalidade para usuários reais.

## 15. Plano incremental de implementação

Elabore um plano dividido em etapas pequenas, independentes quando possível, verificáveis e com critérios de aceite claros.

Cada etapa deverá conter:

- Objetivo.
- Justificativa.
- Escopo.
- Componentes afetados.
- Arquivos ou módulos relevantes.
- Dependências.
- Alterações previstas no modelo de dados.
- Riscos.
- Estratégia de testes.
- Critérios de aceite.
- Estratégia de rollback, quando aplicável.
- Estimativa relativa de esforço: pequeno, médio ou grande.

Identifique quais etapas são necessárias para uma primeira versão funcional e quais podem ser adiadas.

Priorize a entrega de uma primeira versão em que:

1. O fluxo cloud autenticado permita criar/acessar uma empresa conforme o processo temporário de primeira empresa, cujo mecanismo operacional ainda precisa ser definido.
2. O primeiro criador seja o único administrador inicial.
3. Os dados existentes possam ser migrados com segurança.
4. O administrador possa convidar outra pessoa por e-mail, para acesso e configuração de senha (formato/escopo a definir).
5. Ambos possam acessar os mesmos dados em computadores diferentes.
6. As alterações sejam disponibilizadas aos demais usuários de maneira consistente.
7. Usuários não autorizados não consigam acessar os dados.
8. As funcionalidades existentes continuem operacionais.

A primeira versão não precisa incluir funcionamento offline, permissões customizáveis, assinaturas comerciais ou a aplicação web, salvo se alguma dessas funcionalidades for identificada como indispensável.

## 16. Entregáveis esperados

Apresente o resultado da análise com a seguinte estrutura:

### 16.1. Resumo executivo

Descreva a situação atual, a solução recomendada e os principais motivos da recomendação.

### 16.2. Diagnóstico da arquitetura existente

Documente os componentes atuais, os acoplamentos identificados e as evidências encontradas no código.

### 16.3. Alternativas arquiteturais

Apresente as alternativas avaliadas, seus benefícios, limitações, riscos e uma matriz comparativa.

### 16.4. Arquitetura recomendada

Apresente:

- Diagrama de componentes.
- Fluxo de autenticação.
- Fluxo de autorização.
- Fluxo de acesso aos dados.
- Fluxo de colaboração entre usuários.
- Fluxo de armazenamento de arquivos.
- Fluxo de sincronização, somente se recomendado.

Utilize diagramas Mermaid quando apropriado.

### 16.5. Modelo de dados proposto

Apresente as entidades, relacionamentos, alterações necessárias e um diagrama conceitual do modelo de dados.

### 16.6. Estratégia de segurança

Documente autenticação, autorização, isolamento multi-tenant, políticas RLS, gestão de sessões e operações privilegiadas.

### 16.7. Estratégia de migração

Descreva como preservar e migrar os dados e arquivos existentes.

### 16.8. Análise de impacto

Identifique os módulos, arquivos, funcionalidades e dependências que precisarão ser modificados, adicionados ou eventualmente removidos.

### 16.9. Plano de implementação

Apresente as etapas incrementais, dependências, critérios de aceite e estimativas relativas de esforço.

### 16.10. Estratégia de testes

Documente os testes necessários para garantir segurança, consistência e preservação das funcionalidades.

### 16.11. Infraestrutura e custos

Apresente os serviços necessários, custos estimados, limitações e possíveis estratégias de crescimento.

### 16.12. Riscos e decisões pendentes

Classifique os riscos identificados e apresente as decisões que precisam ser validadas antes da implementação.

Diferencie claramente:

- Fatos identificados no código.
- Hipóteses.
- Recomendações.
- Decisões pendentes.
- Informações que não puderam ser verificadas.

### 16.13. Escopo da primeira versão

Defina explicitamente o que deverá fazer parte da primeira entrega e o que ficará fora do escopo.

## 17. Restrições finais

- Não implemente nenhuma funcionalidade.
- Não modifique o código-fonte.
- Não instale dependências.
- Não execute migrations.
- Não provisione infraestrutura.
- Não altere bancos de dados existentes.
- Não realize commits.
- Não introduza alterações no comportamento da aplicação.
- Não exponha credenciais ou informações sensíveis encontradas durante a análise.
- Não assuma que o SQLite precisa ser mantido.
- Não assuma que o funcionamento offline seja obrigatório.
- Não assuma que seja necessário desenvolver um backend próprio.
- Não proponha uma arquitetura excessivamente complexa para atender requisitos futuros ainda não confirmados.

Caso encontre decisões que dependam de requisitos de negócio não definidos, apresente as alternativas, recomende uma opção quando houver evidências suficientes e registre as perguntas necessárias para validação.

O objetivo final desta atividade é produzir um plano técnico fundamentado no código existente, que possa ser revisado e aprovado antes de qualquer implementação.

Encerre a atividade após apresentar o planejamento e aguarde aprovação explícita para iniciar qualquer alteração no projeto.
