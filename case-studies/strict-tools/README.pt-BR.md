# Duas chamadas completas e um evento a menos

[English](README.md)

Uma ferramenta de previsão do tempo recebe duas cidades. Os argumentos das duas chamadas são válidos e o motivo de parada é `tool_use`. Basta retirar a última quebra de linha para o [leitor SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation) deixar de entregar `message_stop`, mesmo com o JSON completo.

Para [ferramentas do cliente em modo estrito na API Messages](https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use#streaming-strict-tool-calls), aguarde tanto `message_stop` quanto `stop_reason: tool_use`. Descarte as chamadas em caso de erro. O exemplo observa respostas simuladas sem registrar funções, usar credenciais ou se conectar a um provedor.

## Teste a partir da raiz do repositório

Com Node.js 20 ou mais recente, rode `node --test case-studies/strict-tools/cases.test.mjs`. Os dois testes conferem oito finais de resposta com entrega inteira, com cortes dentro de caracteres acentuados e byte a byte. Dispensam SDK.

| Caso | O que chega ao leitor |
| --- | --- |
| complete | Duas chamadas fechadas, tool_use, message_stop. Só este controle atende às duas condições. |
| closed-limit | Duas chamadas fechadas, max_tokens, message_stop. |
| open-limit / open-schema | A segunda chamada ficou incompleta. Um limite ou falha de esquema precede message_stop. |
| open-error | Um erro interrompe a segunda chamada. |
| eof-in-input | A segunda chamada termina no meio de um texto, sem motivo de parada. |
| eof-before-stop / eof-in-stop | Duas chamadas fechadas, tool_use e fim do fluxo antes ou no meio do último evento. |

## Compare dois SDKs se quiser

Use uma cópia isolada do repositório onde o SDK desejado já esteja instalado. Rode um dos comandos na raiz do repositório. Os SDKs são opcionais e ficam fora das dependências do pacote.

```sh
node case-studies/strict-tools/emit.mjs | python -I -B case-studies/strict-tools/read_sdk.py
node case-studies/strict-tools/read-sdk.mjs
```

Compare as linhas `complete` e `eof-in-stop`. No Python com anthropic 0.73.0 ou 2.23.0, `get_final_message()` devolveu dados idênticos nas duas linhas. Só a resposta completa terminou em `message_stop`. No JavaScript com @anthropic-ai/sdk 0.129.0 ou 0.133.0, `finalMessage()` rejeitou a resposta cortada. Os resultados valem para as versões testadas. Uma conexão real também pode lançar uma exceção antes do fim do fluxo.

Para testar outro leitor, encaminhe a saída de `emit.mjs` para ele. Cada linha JSON contém um identificador, um plano e uma lista de fragmentos em Base64. Decodifique cada fragmento em bytes separadamente e entregue os fragmentos na ordem original a um novo fluxo por linha. Guarde a sequência de eventos junto com o objeto final. Os leitores opcionais verificam o comportamento observado e nunca executam uma ferramenta.
