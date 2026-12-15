# Controles da operação

Dois módulos, escolhidos no topo do menu:

- **Controle de Equipamentos**: tablets e celulares por operação: quantos existem, como estão, o que está parado na TI e quanto custou.
- **Quebra de FEFO**: quebras de FEFO do WCS ligadas às autorizações do Forms, com painel para mandar no grupo.

É um site estático: os dados ficam salvos **no navegador** de quem usa (localStorage). Não precisa de banco nem de servidor, então funciona na Vercel.

## Rodar

- **Vercel**: importe o repositório. O `vercel.json` já publica a pasta `public` como site estático.
- **No computador** (Node 22.13+): `npm start` e abra http://localhost:3000.

## Backup

Os dados ficam só no navegador onde foram cadastrados. Use os botões no menu:

- **Salvar backup**: baixa um arquivo `.json` com tudo.
- **Carregar backup**: substitui os dados deste navegador pelos do arquivo. Serve para passar os dados para outro computador.

Limpar os dados de navegação apaga o cadastro, então salve um backup de vez em quando.

### Lixeira e cópias automáticas

Na tela **Lixeira e cópias** (módulo Equipamentos):

- **Lixeira**: aparelhos excluídos (com o histórico de manutenções) ficam 30 dias e podem ser restaurados.
- **Cópias automáticas**: uma cópia por dia dos últimos 7 dias, feita na primeira vez que o sistema é aberto ou alterado no dia. Também é guardada uma cópia antes de carregar um backup ou de voltar para outra cópia. Dá para restaurar ou baixar como arquivo de backup.

Lixeira e cópias ficam no mesmo navegador, então não substituem o **Salvar backup**. A Quebra de FEFO não entra nas cópias porque pode ser importada de novo a partir das planilhas.

## Importar a planilha

```bash
npm run importar -- "C:\caminho\Controle_Tablets.xlsx" --substituir
npm run exportar -- "C:\caminho\backup-aparelhos.json"
```

O primeiro comando lê a primeira aba da planilha (**Base Atual**: patrimônio, local, equipamento, estado, com quem está, observação e datas de envio/devolução à TI) para um banco local em `dados/`. O segundo gera o arquivo de backup, que depois é aberto no site com **Carregar backup**.

## Telas: Controle de Equipamentos

- **Painel**: total de aparelhos; tablets por operação (corporativo x pessoal); celulares por operação; tablets funcionando, na TI e danificados; danos por tipo; há quanto tempo cada aparelho está na TI; custo total de manutenções.
- **Aparelhos**: cadastro, busca e filtros. Daqui se envia o aparelho para a TI.
- **Manutenção TI**: o que está na TI agora e há quantos dias, valor gasto (só registro: o aparelho continua na TI; dá para lançar em vários de uma vez com **Lançar valor**), retorno com data e custo (já vem com o valor gasto), e histórico.
- **Disponibilidade**: necessidade x disponível por operação. A necessidade é editada direto na tabela.
- **Relatório**: texto pronto para copiar e colar no grupo do WhatsApp.

## Regras

- Operações: Recarga, Carregamento das 10h e Carregamento usam tablet e celular. Linha de produção, Apontadores e Inteligência usam só tablet.
- Todo tablet é **corporativo** ou **pessoal**.
- Situação: **Funcionando**, **Danificado** (com o tipo de dano, ainda fora da TI) ou **Na TI**.
- **Disponível** = aparelho da operação funcionando (corporativo ou pessoal). Danificados e na TI não contam.
- No total da disponibilidade, a falta em uma operação não é compensada pela sobra em outra.
- O tempo parado na TI fica âmbar a partir de 15 dias e vermelho a partir de 30.
- Ao registrar o retorno, o aparelho volta como *Funcionando* (consertado) ou *Danificado* (sem conserto).

## Quebra de FEFO

Clique em **Subir planilhas** e escolha as duas de uma vez, arraste os arquivos .xlsx para a tela ou copie as células no Excel (com o cabeçalho) e cole com Ctrl+V. O sistema reconhece qual planilha é do WCS e qual é do Forms pelas colunas, e já abre o Painel. O que já foi importado não se repete.

- **WCS** (exportação das quebras): usa Data, Código, Produto, Endereço da Quebra, Validade da quebra, Endereço recomendado, Validade recomendada e Usuário. Cada linha é um palete tirado fora do FEFO.
- **Forms** (respostas de autorização): usa Data, Item, Rua, Empilhador, Tipo de quebra (o motivo) e Apontador.

O WCS é a base; o Forms é a validação. Cada linha do WCS fica em uma de três situações:

- **Autorizada**: existe resposta no Forms com o **mesmo item** (= código) e a **mesma rua** (= endereço da quebra), preenchida no mesmo dia ou até as **06h do dia seguinte**. Não conta como quebra de FEFO; o motivo vem do Forms.
- **Endereço igual ao recomendado**: o endereço da quebra é o próprio endereço recomendado. Não conta.
- **Quebra de FEFO**: o que sobra, sem resposta no Forms. É isso que o painel conta.

- **Painel**: filtro por dia e por colaborador; quebras de FEFO e o % sobre as retiradas fora do FEFO, colaborador com mais quebras, autorizadas no Forms, quebras por dia (ou por hora, com um dia escolhido), ranking de colaboradores e motivos das autorizadas. Os botões **Copiar imagem**, **Baixar imagem** e **Copiar texto** geram o painel para o grupo do WhatsApp.
- **Quebras**: a lista de cada linha do WCS com a situação, com pesquisa e filtros por dia, colaborador e situação/motivo.

O backup (menu) inclui os dados dos dois módulos.
