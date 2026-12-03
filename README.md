# Controle de Aparelhos

Controle de tablets e celulares por operação: quantos existem, como estão, o que está parado na TI e quanto custou.

É um site estático: os dados ficam salvos **no navegador** de quem usa (localStorage). Não precisa de banco nem de servidor, então funciona na Vercel.

## Rodar

- **Vercel**: importe o repositório. O `vercel.json` já publica a pasta `public` como site estático.
- **No computador** (Node 22.13+): `npm start` e abra http://localhost:3000.

## Backup

Os dados ficam só no navegador onde foram cadastrados. Use os botões no menu:

- **Salvar backup**: baixa um arquivo `.json` com tudo.
- **Carregar backup**: substitui os dados deste navegador pelos do arquivo. Serve para passar os dados para outro computador.

Limpar os dados de navegação apaga o cadastro, então salve um backup de vez em quando.

## Importar a planilha

```bash
npm run importar -- "C:\caminho\Controle_Tablets.xlsx" --substituir
npm run exportar -- "C:\caminho\backup-aparelhos.json"
```

O primeiro comando lê a primeira aba da planilha (**Base Atual**: patrimônio, local, equipamento, estado, com quem está, observação e datas de envio/devolução à TI) para um banco local em `dados/`. O segundo gera o arquivo de backup, que depois é aberto no site com **Carregar backup**.

## Telas

- **Painel**: total de aparelhos; tablets por operação (corporativo x pessoal); celulares por operação; tablets funcionando, na TI e danificados; danos por tipo; há quanto tempo cada aparelho está na TI; custo total de manutenções.
- **Aparelhos**: cadastro, busca e filtros. Daqui se envia o aparelho para a TI.
- **Manutenção TI**: o que está na TI agora e há quantos dias, retorno com data e custo, e histórico.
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
