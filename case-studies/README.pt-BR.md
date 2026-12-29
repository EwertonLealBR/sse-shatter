# Reproduza uma transmissão nativa do OpenBridge

[English](README.md)

Uma transmissão interrompida pode deixar a sessão presa ao modelo errado? Este teste independente reproduz o erro de contabilização da [issue #150 do OpenBridge](https://github.com/d-kavinraja/openbridge/issues/150) com um proxy HTTP local, um provedor Anthropic simulado e dados sintéticos. Confere os bytes recebidos pelo cliente, tentativas, erros, consumo de tokens e pedidos de gravação do modelo. Dispensa chave de API e alterações nas dependências do OpenBridge.

## Um único byte pode esconder o fim da resposta?

Na pasta do sse-shatter, com Node.js 20 ou mais recente, rode o comando abaixo. O exemplo usa a biblioteca local e uma resposta Fetch sintética. Dispensa provedor, cópia do OpenBridge e instalação de pacotes.

```sh
node --test case-studies/last-byte.test.mjs
```

Os sete testes devem passar. Todas as respostas têm status HTTP 200, o texto `ação` e o objeto JSON de `message_stop` inteiro. O leitor só entrega o último evento quando recebe [uma linha em branco](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation).

| Últimos bytes da transmissão | Remova um byte | Remova dois bytes |
| --- | --- | --- |
| LF LF | Interrompida | Fora deste teste |
| CR CR | Interrompida | Fora deste teste |
| CRLF CRLF | Evento entregue, o CR final ainda conta | Interrompida |

Para reproduzir um erro, troque temporariamente o corpo de `sawStop(response)` por `return response.ok;` e rode de novo. Três testes falham. Substitua o corpo pelo seu leitor e retorne um booleano indicando se ele entregou `message_stop`. Cada execução separa os dois bytes UTF-8 do `ç`. Esses testes verificam a entrega no fim de uma sequência sintética curta. Não validam sucesso do provedor, cobrança ou o ciclo completo da mensagem.

[Compare chamadas de previsão do tempo em modo estrito no Python e no JavaScript](strict-tools/README.pt-BR.md) e veja como os dois SDKs tratam a falta do último byte.

## Teste com o OpenBridge

A partir da raiz do sse-shatter, use Node.js 20 ou superior e indique o caminho para uma cópia local confiável do OpenBridge. O script importa código dessa cópia. Nenhuma instalação de pacote é necessária. A [versão testada no PR #211](https://github.com/EwertonLealBR/openbridge/commit/0242390e6ab191a818eaeb3034671e35907cd871) deve mostrar `PASS 45` no modo rápido. Este é um ensaio independente que usa o sse-shatter fora do OpenBridge.

```sh
node case-studies/openbridge.mjs "../openbridge" LF-truncated whole
node case-studies/openbridge.mjs "../openbridge" --quick
node case-studies/openbridge.mjs "../openbridge"
```

O primeiro comando envia uma única resposta cujo último evento termina sem linha em branco. Na [revisão 1c339b0](https://github.com/d-kavinraja/openbridge/commit/1c339b02d3dfff3f6055f11efd9bec67db1e4a37), ele informa um sucesso indevido, zero erros e um pedido de gravação do modelo. A versão corrigida mostra `PASS 1`. O status HTTP continua 200 porque a transmissão já começou.

## Interprete os resultados

O modo rápido faz 45 execuções. O completo faz 2.080. São três quebras de linha (LF, CRLF e CR) e três desfechos por estilo (completo, interrompido e erro explícito seguido de encerramento). Os planos rápidos são `whole`, `byte`, `utf8`, `crlf` e `seed:13`. A rodada completa também divide a transmissão em duas partes em cada posição interna entre bytes. Alguns planos geram partes idênticas.

Para isolar um comportamento, troque `LF-truncated whole` por um caso e plano como `CRLF-error split:52`. Consulte a sintaxe com `node case-studies/openbridge.mjs --help`. Falhas encerram a execução com código 1. Os bytes são conferidos por plano. A contabilização é comparada por caso depois que o proxy fecha. Execute um plano isolado para investigar uma divergência.

O proxy usa uma conexão local, estado temporário e uma função que intercepta a seleção do modelo. Cada caso remove sua própria pasta temporária. O teste cobre somente SSE nativo. Não testa provedor real, gravação real da sessão nem as rotas traduzidas e serve. Mantenha este exemplo fora da árvore de código do OpenBridge.
