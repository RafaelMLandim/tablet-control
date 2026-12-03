# Controle de Aparelhos

Controle de tablets e celulares por operação: quantos existem, como estão, o que está parado na TI e quanto custou.

## Rodar

Só precisa do **Node 22.13 ou mais novo**. Não tem Docker nem `npm install`.

```bash
npm start        # abre em http://localhost:3000
```

Para outros computadores da rede acessarem, use o IP desta máquina (ex.: `http://192.168.0.6:3000`).
Para mudar a porta: `PORT=8080 npm start`.

## Importar a planilha

```bash
npm run importar -- "C:\caminho\Controle_Tablets.xlsx"
npm run importar -- "C:\caminho\Controle_Tablets.xlsx" --substituir   # apaga tudo e importa de novo
```

Lê só a primeira aba da planilha (**Base Atual**): patrimônio, local, equipamento, estado, com quem está (coluna Auxiliar), observação e datas de envio/devolução à TI. O patrimônio vira a Identificação. Patrimônio repetido fica com uma linha só, e o resumo no final avisa o que precisa ser conferido.

Os dados ficam em `dados/tabletcontrol.db`. Para fazer backup, basta copiar a pasta `dados`.

## Telas

- **Painel**: total de aparelhos; tablets por operação (corporativo x pessoal); celulares por operação; tablets funcionando, na TI e danificados; danos por tipo (tela quebrada, amassado, com senha, outros); há quanto tempo cada aparelho está na TI; custo total de manutenções.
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