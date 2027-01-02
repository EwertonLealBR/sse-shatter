# sse-shatter

[English](README.md) · [Exemplos](examples/) · [Como contribuir](CONTRIBUTING.md)

Descubra em qual byte seu leitor de Server-Sent Events perde texto. Passe a mesma resposta pelo **seu parser** de uma vez, byte a byte, em fragmentos reproduzíveis ou com uma interrupção no meio do evento. Repita a falha sem chave de API, servidor ou conversas reais de clientes.

**Node.js 20+ · ESM · sem dependências · funciona offline**

**[Teste no navegador](https://ewertonlealbr.github.io/sse-shatter/#pt-52)** · [Compare com o byte 53](https://ewertonlealbr.github.io/sse-shatter/#pt-53)

Mova o corte do byte 52 para o 53 e veja o “ç” voltar. Compartilhe o endereço para reproduzir o mesmo corte ou abra [docs/index.html](docs/index.html) sem internet.

Selecione **Baixar JSON** no [laboratório online](https://ewertonlealbr.github.io/sse-shatter/#pt-52) para obter os mesmos dois trechos em Base64 de `sse-shatter emit --fixture delta --case split:52`. A transmissão completa de 140 bytes fica dividida em 52 e 88 bytes. Os exemplos de Python e Node na página acompanham o corte escolhido e rodam sem instalar pacotes. Eles comparam o texto decodificado antes de interpretar os eventos SSE.

## Use nos seus testes

Com Node.js 20+ e um projeto npm existente, instale a versão do GitHub como dependência de desenvolvimento. Não precisa de conta no registro.

```sh
npm install --save-dev --ignore-scripts https://github.com/EwertonLealBR/sse-shatter/releases/download/v0.8.0/sse-shatter-0.8.0.tgz
node --input-type=module -e "import { replay } from 'sse-shatter'; console.log(replay('ç', 'byte').length)"
```

O resultado esperado é `2`, um fragmento por byte UTF-8. Use [probe](#confira-o-texto-que-chega-ao-aplicativo) para conferir o texto final ou [probeDelivery](#o-primeiro-evento-chega-antes-da-próxima-leitura) para conferir quando cada evento chega. Os dois estão disponíveis em `sse-shatter/probes` com declarações de tipos para TypeScript. Funcionam offline com o seu leitor local. Os exemplos de linha de comando abaixo usam uma cópia do repositório.

Em um projeto npm com instalação direta, rode `node node_modules/sse-shatter/examples/ci.mjs` para conferir o leitor incluído nas cinco amostras. Para testar seu próprio leitor, use `npm exec --offline -- sse-shatter check ./reader.mjs --all-cuts` com um adaptador local de confiança. Na versão 0.7.0, use um objeto de opções separado por chamada simultânea de `check()`. Mudar `events` ou `isolate` antes de uma verificação terminar pode alterar o resultado.

**Bytes de um iframe ou ambiente de testes.** A partir da versão 0.7.2, passe um `Uint8Array` de outra janela diretamente para `reference`, `replay` ou `check`. Só os bytes do trecho selecionado contam para o limite de 65.536 bytes. Na versão 0.7.1, copie o trecho na janela que vai receber os dados com `new Uint8Array(view)`.

**TypeScript e Fetch.** Cada fragmento tem sua própria cópia dos bytes. Passe o fragmento diretamente para `new Response(chunk)` ou `new Blob([chunk])`, mesmo quando a entrada usa memória compartilhada. Para testar a decodificação entre leituras, entregue os fragmentos em ordem ao mesmo leitor. Juntá-los antes esconde o corte que você quer testar.

## Reproduza a perda de um caractere

Na raiz do repositório, execute o comando abaixo. Não é preciso instalar nada.

```sh
node bin/cli.js check examples/broken.mjs --isolate
```

O exemplo com defeito decodifica cada fragmento por conta própria. Ele passa no primeiro caso e falha no seguinte. O comando **termina com código 1 de propósito**.

```text
FAIL {"ok":false,"checked":2,"case":"utf8","chunks":8,"reason":"value","index":0,"field":"data","offset":10,"isolation":{"checked":1,"match":"split:52"}}
Replay with the same input and adapter. Replace generator flags with --case split:52
```

Na amostra sintética `delta`, o corte após 52 bytes separa os dois bytes de `ç` em `ação`. O primeiro fragmento termina em `C3` e o seguinte começa em `A7`. O campo `offset` indica a posição 10 **dentro dos dados do primeiro evento**, em unidades de código UTF-16. Já `split:52` conta bytes desde o começo da resposta.

```sh
node bin/cli.js check examples/streaming.mjs --case split:52
node bin/cli.js check examples/streaming.mjs --all-cuts
node bin/cli.js check examples/web.mjs --events --fixture edges --all-cuts
```

Os resultados esperados são `PASS 1 case`, `PASS 291 cases` e `PASS 229 cases`. O [leitor incremental](examples/streaming.mjs) mantém o estado do decodificador entre os fragmentos e o finaliza uma vez. O [exemplo de Web Streams](examples/web.mjs) usa uma `Response` local e `TextDecoderStream`.

## Confira o texto que chega ao aplicativo

Um SDK pode terminar a transmissão sem avisar que perdeu um evento. [Rode o exemplo](https://github.com/EwertonLealBR/sse-shatter/blob/main/test/provider.test.mjs) na raiz do repositório com Node.js 20 ou mais recente.

```sh
node --test test/provider.test.mjs
```

O exemplo envia `Olá ` e `ação` em dois eventos e termina com `[DONE]`. Um leitor que interpreta cada bloco da rede isoladamente perde texto em 115 dos 134 cortes possíveis dessa resposta sintética. Essa contagem não estima a frequência de erros em produção. A mesma amostra reproduziu [uma falha no leitor do Helicone](https://github.com/Helicone/ai-sdk-provider/pull/29).

Salve o código abaixo em um arquivo `.mjs` no seu projeto e ajuste a segunda importação para usar seu leitor.

```js
import { probe } from 'sse-shatter/probes';
import { readText } from './meu-app.mjs';

const result = await probe(response => readText(response));
console.log(result);
if (!result.ok) process.exitCode = 1;
```

[O exemplo](examples/provider.mjs) entrega uma nova `Response` da API Fetch a cada chamada. Passe essa resposta ao leitor local, sem fazer requisições. Retorne o texto completo como string ou promessa. Se a resposta inteira já falhar, o teste para em `first: 'whole'`. Caso contrário, testa cada corte e informa a primeira falha e o total. A comparação considera só o texto final. Para conferir ordem, IDs e desconexões, use os testes de eventos abaixo.

Nesta cópia do código, `probe`, `probeJsonLines` e o exemplo de conclusão também aceitam [fluxos de bytes do Fetch](https://fetch.spec.whatwg.org/#concept-http-network-fetch) com `response.body.getReader({ mode: 'byob' })`. Cada solicitação à origem fornece um fragmento planejado. Um buffer menor pode dividi-lo de novo. Uma leitura mínima acima de um ou um array com elementos maiores pode juntar fragmentos. Para observar os cortes planejados, use um `Uint8Array` grande e o mínimo padrão. Use a visão de bytes devolvida pela leitura, pois o buffer fornecido é transferido.

## Um evento JSON pode ocupar duas linhas de dados?

Faça um corte logo depois de `data: {"a":1,\n`. A próxima leitura começa com `data: "b":2}\n\n`. Se o leitor confundir o fim do primeiro bloco com uma linha em branco, vai tentar interpretar metade de um objeto. O inverso também importa. Mesmo com o JSON completo, o [envio do evento SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation) exige uma linha em branco.

Use Node.js 20+ e sse-shatter 0.6.0 ou posterior. A função já vem no pacote, com tipos para TypeScript. Aponte a segunda importação para o leitor do seu SDK. Ele recebe uma nova `Response` da API Fetch a cada chamada e deve devolver um iterável síncrono ou assíncrono de objetos já decodificados. Pode também devolver uma promessa desse iterável.

```js
import { probeJsonLines } from 'sse-shatter/json-lines';
import { readObjects } from './my-reader.mjs';

const report = await probeJsonLines(response => readObjects(response));
console.log(report);
if (!report.ok) process.exitCode = 1;
```

As 230 verificações offline cobrem LF, CRLF e CR em bloco único, com um corte em cada posição possível e byte a byte. Para cada grupo com falhas, o relatório mostra o primeiro corte ou modo que falhou, o motivo e o total de falhas. Se o SDK entrega o último evento ao fim do fluxo de propósito, avalie `no-blank-line` separadamente de `multiline`.

Na [reprodução com o SDK da Portkey](https://github.com/Portkey-AI/portkey-node-sdk/pull/291), a primeira exceção de `response => new Stream(response)` com LF ocorreu em `split:14`. O leitor original (`f750316`) divergiu em 67 cenários e a correção proposta (`e72c3dd`) passou nos 230. Esses números se referem a duas entradas sintéticas.

## Esse erro está em um campo de dados?

Experimente [seis casos em JSON](https://github.com/EwertonLealBR/sse-shatter/blob/main/case-studies/error-fields.json) em qualquer linguagem. Uma linha como `: data: {"error":"demo"}` é um [comentário](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). Procurar `data:` em qualquer ponto da linha pode gerar um alarme falso. Interpretar cada linha de dados separadamente pode esconder um erro real.

Converta cada `wire` para bytes UTF-8. Compare os textos entregues pelos eventos com `data` **antes** de interpretar o JSON. Um único evento pode ter duas linhas de dados separadas por um comentário. O texto esperado contém um LF entre os valores mesmo quando a transmissão usa CRLF.

Na raiz do repositório, rode `node --test case-studies/error-fields.test.mjs`. Para testar seu leitor, substitua `parse(chunks)` no teste por uma função que retorne uma lista de textos. Os sete testes incluem um padrão propositalmente incorreto como controle.

## A transmissão terminou com sucesso?

Na raiz do repositório, rode `node --test test/completion.test.mjs`. As três respostas sintéticas contêm `ação`, mas nesta integração um `error` seguido de `message_stop` continua sendo uma falha. Só `end_turn` seguido de `message_stop` conclui a mensagem. O fim do fluxo após `content_block_stop` indica uma interrupção.

Importe `probeCompletion` de [examples/completion.mjs](examples/completion.mjs) e chame `await probeCompletion(read)`. A função assíncrona `read(response)` recebe uma nova resposta local da API Fetch para cada final, inteira e com cortes dentro dos caracteres UTF-8. Retorne `{ text, status }` com o status `complete`, `failed` ou `interrupted`. Para `failed`, inclua também `errorType: 'invalid_request_error'`.

## O primeiro evento chega antes da próxima leitura?

Experimente [este caso de duas leituras](https://github.com/mastra-ai/mastra/issues/34058#issuecomment-7909434171) com um leitor sequencial. A primeira leitura termina em `\r\r`, o suficiente para emitir o evento 1. A segunda começa com o LF que completa a quebra de linha e traz o evento 2. Um leitor que guarda tudo até o fim pode devolver os valores certos e ainda deixar o usuário esperando.

Na pasta do repositório, rode `node --test test/delivery.test.mjs`. Para experimentar seu leitor, salve o trecho a seguir no seu projeto e ajuste a segunda importação.

```js
import { probeDelivery } from 'sse-shatter/probes';
import { read } from './meu-leitor.mjs';

const result = await probeDelivery(read);
console.log(result);
if (!result.ok) process.exitCode = 1;
```

A função `read({ stream, onChunk })` deve retornar uma promessa que se conclui depois de consumir o fluxo. Chame `onChunk` com cada objeto JSON interpretado. [O exemplo](examples/delivery.mjs) registra quantas chamadas ocorreram antes de cada pedido de dados, incluindo o que encerra o fluxo. O esperado é `beforePull: [0, 1, 2]`. Um leitor que espera o fim pode retornar `[0, 0, 0]` com `received: 2`. O teste verifica a ordem sem usar cronômetros. Leitores que antecipam leituras, duplicam o fluxo ou agrupam respostas precisam de outro critério.

Se o leitor puder antecipar um bloco, rode `node --test examples/read-ahead.test.mjs`. Substitua `oneAhead` no [exemplo](examples/read-ahead.test.mjs) pelo seu leitor. Com um evento completo por bloco, o primeiro retorno precisa ocorrer antes da terceira leitura e pelo menos três antes da leitura que encerra o fluxo. O controle entrega os mesmos quatro valores após o fim do fluxo e falha na verificação de ordem.

## Qual ID fica salvo quando a conexão cai?

Chega uma mensagem com ID `42`. O próximo bloco contém apenas `id: 7\n\n`. A mensagem continua com ID `42`, mas a próxima requisição precisa do ID `7`. Se faltar o último byte, o leitor deve manter o `42`. Comparar só as mensagens entregues deixa [esse erro](https://github.com/bhouston/axios-eventsource/issues/113) passar.

Na cópia do repositório, rode `node --test test/reconnect.test.mjs`. O pacote 0.8.0 ainda não inclui essa função. Para testar o seu leitor, adapte a última importação.

```js
import { replay } from 'sse-shatter';
import { probeReconnect, reconnectCases } from 'sse-shatter/probes';
import { read } from './my-reader.mjs';

const result = await probeReconnect(read);
if (!result.ok) {
  console.error(result);
  const chunks = replay(reconnectCases[result.fixture], result.case);
  await read(chunks);
  process.exitCode = 1;
}
```

Comece cada `read(chunks)` com o ID vazio. Ao fim do fluxo, retorne `{ events: [{ id, data }], lastEventId }` ou uma promessa desse resultado. Use o ID que o cliente enviaria na próxima conexão. Devolva todos os valores como texto, inclusive `''` para o ID vazio. Os [quatro exemplos](examples/reconnect.mjs) cobrem atualizações sem mensagem, limpeza do ID com e sem dois-pontos e IDs com o caractere nulo.

O teste para na primeira falha. Cada fluxo passa inteiro, byte a byte, com um corte em cada posição e com cada prefixo mais curto em bloco único. São 238 leituras se tudo passar. O teste confere o estado do leitor. Teste à parte os cabeçalhos HTTP, as novas tentativas e a reconexão.

<a id="reproduza-28-casos-de-texto-em-qualquer-linguagem"></a>

## Reproduza casos de texto em qualquer linguagem

[Baixe as amostras](examples/text-cases.json). Um leitor pode decodificar todos os bytes corretamente e ainda perder um evento inteiro se procurar apenas `data: ` com espaço. Experimente `chat.compact`, sem espaço, e `chat.one-lf`, sem a linha vazia final.

Se seu leitor só aceita Chat Completions, teste apenas os 20 casos de chat. Com Node.js 20+ e sse-shatter 0.7.0 instalado, salve o trecho como `check.mjs` e execute `node check.mjs`.

```js
import { checkText, readExample } from 'sse-shatter/text';

const report = await checkText(readExample, 'chat');
if (report.failed) throw new Error(JSON.stringify(report.first));
console.log(report.checked); // 1495
```

Substitua `readExample` pela sua função síncrona ou assíncrona. Ela recebe `(format, chunks)` e devolve um array com os trechos de texto na ordem recebida. Use `'messages'` para os 14 casos de Messages (1.501 verificações). Se houver falha, o relatório identifica o caso e o corte nos bytes sem imprimir seu texto. A função usa o Node para carregar os casos do disco.

**Leitor assíncrono em Python 3.10 ou superior, só com a biblioteca padrão.** Use **Download raw file** no GitHub para salvar [check_text.py](examples/check_text.py) e [text-cases.json](examples/text-cases.json) na mesma pasta. Salve o exemplo abaixo como `smoke.py` nessa pasta e execute `python -B smoke.py`. Não precisa instalar Node nem clonar o projeto.

```python
import asyncio
from check_text import check_text_async, read_example

async def stream(fmt, chunks):
    for delta in read_example(fmt, chunks):
        yield delta

report = asyncio.run(check_text_async(stream, "chat.bom"))
print(report)
if report["failed"]:
    raise SystemExit(1)
```

O resultado esperado é de 52 verificações e zero falhas. Substitua `stream` pelo seu gerador assíncrono ou por uma corrotina que devolva uma lista de fragmentos de texto. Envie todos os blocos do mesmo teste ao mesmo leitor e reinicie o leitor no próximo teste. Se o loop de eventos já estiver em execução, use `await check_text_async(stream, "chat.bom")`. A verificação compara os fragmentos finais em ordem, sem medir o tempo de entrega.

Na raiz do repositório, os dois comandos abaixo também aceitam `chat`, `messages` ou o identificador de um caso. O terminal mostra um resumo. Omita o seletor para executar os 34 casos.

```sh
node examples/check-text.mjs
python -I -B examples/check_text.py
```

O resultado esperado é `{"checked":2996,"failed":0}`. Acrescente `--broken chat.utf8` a qualquer comando para provocar uma falha. Dos 74 cortes individuais, oito separam partes de um caractere. A leitura byte a byte também falha. A leitura integral passa. Os casos são fictícios e não medem a taxa de erro em produção.

Acrescente `chat.u2028` a um dos comandos e depois experimente `chat.u2028-escaped`. O leitor deve emitir os mesmos dois trechos nos dois casos. Se só o segundo passar, confira a separação das linhas. Em Python, `str.splitlines()` também separa o texto em U+2028, U+2029 e U+0085 dentro de uma string JSON. O [SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream) usa apenas CR, LF ou CRLF. Repita a comparação com `chat.u2029` e `chat.u0085`.

### Localize e repita um corte que falhou

Use a versão 0.8.0 ou posterior nesta seção. Na 0.7.2, o JavaScript ignora o terceiro argumento de `checkText` sem avisar. Ao repetir um único corte, confira se `report.checked === 1`. O exemplo em Python agora para de interpretar eventos em `message_stop`, como o exemplo em Node.

Se a primeira falha indicar `byte`, teste só as divisões em dois blocos. Na cópia deste repositório, um leitor consegue repetir o resultado do outro. As duas demonstrações terminam de propósito com código 1.

```sh
node examples/check-text.mjs --broken --plan splits chat.utf8
python -I -B examples/check_text.py --broken --plan split:45 chat.utf8
```

O primeiro comando testa 74 cortes. A primeira das oito falhas aparece em `split:45`. O segundo comando repete só esse corte. Os primeiros 45 bytes terminam no meio do **ó** de **diagnóstico**, deixando 30 bytes para a segunda leitura. Retire `--broken` para conferir o leitor de referência.

Com seu próprio leitor, use `await checkText(read, 'chat.utf8', 'splits')` ou `await check_text_async(read, "chat.utf8", plan="splits")`. Em Python síncrono, use `check_text` com os mesmos argumentos. Para repetir a falha, passe o ID e o plano que o relatório indicou. O plano exige o ID de um caso específico. Use `whole`, `byte`, `splits` ou `split:N` com dois blocos não vazios. Omita o plano para executar a verificação completa original.

- Codifique cada `wire` em UTF-8, preservando todas as quebras de linha e ocorrências de U+FEFF. Reinicie o leitor a cada teste. Envie tudo de uma vez, um byte por vez e depois em dois blocos para cada posição de corte entre bytes.
- Passe o campo `format` (`chat` ou `messages`) e os blocos ao seu leitor. Compare a lista ordenada de fragmentos de texto emitidos com `deltas`, inclusive quando ela estiver vazia. Em [JavaScript](examples/check-text.mjs), chame `await checkText(read, 'chat.compact')`. Em [Python 3.10+](examples/check_text.py), use `check_text(read, 'chat.compact')`. Omita o identificador para testar tudo.
- São fragmentos mínimos de [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events/) e [Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) para testar a separação dos eventos. Um SDK pode exigir eventos adicionais. O texto esperado segue as [regras de envio do SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). Remova apenas a primeira marca de ordem de bytes (BOM) no início, una campos de dados consecutivos com LF e descarte o evento inacabado no fim da transmissão. O aplicativo pode informar separadamente que a resposta foi interrompida.

Os leitores Node dos exemplos tratam a marca inicial explicitamente para evitar [uma falha ao dividir a sequência](https://github.com/nodejs/node/issues/67561). Os casos `double-bom` e `embedded-bom` verificam se uma segunda marca ou um U+FEFF no conteúdo permanece após a decodificação. Se apenas `double-bom` falhar, confira se o decodificador e o leitor SSE removem a marca inicial. Se o leitor já faz isso, preserve a marca no decodificador com `new TextDecoder("utf-8", { ignoreBOM: true })`.

## Teste com uma biblioteca de streaming

O [adaptador opcional de eventsource-parser](examples/eventsource-parser.mjs) preserva o estado do leitor UTF-8 e o último ID de evento entre chamadas. Em uma cópia limpa com Node 22.12 ou superior, rode

```sh
npm install --ignore-scripts --no-save --no-package-lock eventsource-parser@4.1.3
node bin/cli.js check examples/eventsource-parser.mjs --events --fixture delta --all-cuts
node examples/check-eventsource-text.mjs
```

O [segundo script](examples/check-eventsource-text.mjs) verifica o texto dos dois formatos, inclusive com a marca inicial dividida ou duplicada. O esperado é zero falhas em cada formato.

O exemplo `delta` executa 291 verificações. Repita com `tool`, `edges`, `cutoff` e `malformed` para chegar a 1.157 no total. Apenas esse exemplo depende da biblioteca externa. Um evento SSE pode transportar JSON inválido sem quebrar o protocolo.

## Teste o seu leitor

Crie um módulo ES local de confiança. Exporte como padrão uma função que recebe um novo array de fragmentos `Uint8Array` a cada execução. Devolva os textos `data` dos eventos na ordem de chegada, em um array ou uma promessa que resolva para um array. Crie um leitor novo em cada chamada. O exemplo abaixo ilustra um leitor de texto que chama uma função ao receber eventos. Substitua a criação e a finalização pelas chamadas da sua implementação.

```js
import { createReader } from './my-reader.mjs';

export default function parse(chunks) {
  const out = [];
  const reader = createReader(event => out.push(event.data));
  const decoder = new TextDecoder();
  for (const chunk of chunks) reader.feed(decoder.decode(chunk, { stream: true }));
  reader.feed(decoder.decode());
  reader.finish();
  return out;
}
```

Se o leitor em produção já recebe bytes, entregue os fragmentos diretamente a ele para testar a decodificação real. Para conferir metadados, use `--events` e devolva objetos com textos nos campos `{ data, event, id }`. O nome de evento padrão é `message`. O último ID válido persiste até ser redefinido e começa como texto vazio.

```sh
node bin/cli.js check my-adapter.mjs --fixture tool --seed 7 --trials 40 --json
node bin/cli.js check my-adapter.mjs --file my-synthetic.sse --isolate
```

Teste a leitura SSE antes de interpretar JSON ou tratar `[DONE]`. Use uma amostra pequena com eventos conhecidos. Arquivos vazios ou sem delimitadores válidos podem produzir zero eventos.

## Integração contínua em JavaScript

O trecho abaixo funciona em um arquivo `.mjs` na raiz do repositório. O nome do pacote aponta para o próprio projeto. O arquivo [examples/ci.mjs](examples/ci.mjs) percorre as cinco amostras.

```js
import assert from 'node:assert/strict';
import { check, fixture, reference, replay } from 'sse-shatter';
import parse from './examples/streaming.mjs';

const wire = fixture('delta');
const result = await check(parse, wire, { allCuts: true, isolate: true });
assert.ok(result.ok, JSON.stringify(result));

assert.equal(reference(wire).length, 3);
assert.deepEqual(replay(wire, 'split:52').map(chunk => chunk.length), [52, 88]);
```

Use `npm test` para conferir a biblioteca e a interface de linha de comando. Rode `node examples/ci.mjs` para testar todas as amostras. Para usar esta cópia em outro projeto local, adicione a pasta como dependência de desenvolvimento local. A execução independe de publicação no registro npm.

## Escolha os cortes

`check(parser, input, options)` aceita uma string ou um `Uint8Array`. A execução para na primeira falha. A sequência padrão passa por `whole`, `utf8`, `crlf`, `byte` e oito sementes a partir de 42. Dois planos podem gerar cortes iguais para a mesma entrada. `checked` conta as execuções principais. As tentativas de isolamento são contadas à parte.

| Plano | O que o leitor recebe |
| --- | --- |
| `whole` | Um fragmento ou um array vazio se não houver bytes |
| `utf8` | Um corte antes de cada byte de continuação UTF-8 |
| `crlf` | Um corte dentro de cada par CRLF |
| `byte` | Um byte de cada vez |
| `seed:N` | Fragmentos reproduzíveis de 1 a 32 bytes, com possível sobra menor no fim |
| `split:N` | Dois fragmentos separados após N bytes, 0 < N < tamanho em bytes |
| `pair:A,B` | Três leituras até os bytes A, B e o fim. 0 ≤ A ≤ B ≤ tamanho em bytes. Cortes iguais mantêm uma leitura vazia. |
| `prefix:N` | Apenas os N primeiros bytes, 0 ≤ N < tamanho em bytes, seguidos do fim do fluxo |
| `prefix:N@split:K` | Duas leituras e fim do fluxo. Leia K bytes e depois N−K bytes, com 0 < K < N < tamanho em bytes. |

Simule uma queda de conexão depois do primeiro evento com um corte dentro do `ç`. As duas leituras entregam 52 e 65 bytes. O leitor deve emitir o primeiro evento uma única vez e descartar o segundo, que ficou incompleto. Esse plano exige seleção explícita. A busca padrão e `--all-cuts` mantêm o mesmo custo e a mesma quantidade de casos.

```sh
node bin/cli.js check examples/web.mjs --fixture delta --events --case prefix:117@split:52
node bin/cli.js emit --fixture delta --case prefix:117@split:52
```

| Terminal | Biblioteca | Comportamento |
| --- | --- | --- |
| `--case split:52` | `only: 'split:52'` | Executa um único plano. Omita seed, trials, allCuts e allPairs. |
| `--seed N` | `seed: N` | Primeira semente inteira sem sinal de 32 bits. As seguintes avançam de um em um e reiniciam em zero após o limite. |
| `--trials N` | `trials: N` | Faz de 0 a 256 execuções com semente além dos quatro planos básicos |
| `--all-cuts` | `allCuts: true` | Acrescenta cada corte isolado e cada prefixo mais curto, inclusive o vazio |
| `--all-pairs` | `allPairs: true` | Substitui a série padrão por todos os pares de cortes, incluindo as extremidades (até 160 bytes) |
| `--isolate` | `isolate: true` | Testa isoladamente até 64 cortes do plano que falhou com vários fragmentos |
| `--events` | `events: true` | Compara também nomes de eventos e IDs persistentes |
| `--json` | objeto de resultado | Gera um relatório em JSON por verificação concluída |

O isolamento procura o mesmo diagnóstico, inclusive a posição quando disponível. Isso não comprova a causa nem testa todas as combinações de fragmentos. Em caso de exceção, só a categoria é comparada para evitar expor a mensagem. Se nenhum corte se repetir isoladamente, use o plano original. Mantenha a mesma versão, os mesmos bytes, o adaptador e o modo de comparação.

### Uma leitura vazia pode transformar um evento em dois?

No [teste de regressão](https://github.com/EwertonLealBR/sse-shatter/blob/main/test/pairs.test.js), o leitor esquece o CR quando recebe um trecho vazio antes do LF. Todos os cortes isolados passam. Com `pair:7,7`, ele interpreta o LF como uma linha em branco e divide em dois um evento de várias linhas.

Na pasta do código-fonte atual, teste o leitor correto com os mesmos bytes.

```js
import { check, replay } from 'sse-shatter';
import parse from './examples/streaming.mjs';

const wire = 'data:a\r\ndata:b\n\n';
console.log(await check(parse, wire, { allPairs: true })); // { ok: true, checked: 153 }
console.log(replay(wire, 'pair:7,7').map(chunk => chunk.length)); // [7, 0, 9]
```

Rode `node bin/cli.js check examples/streaming.mjs --all-pairs` para testar a amostra delta. Use essa opção separada das sementes, tentativas, cortes isolados ou de um caso específico. Para N bytes, há (N + 1)(N + 2)/2 combinações, até 13.041 chamadas ao adaptador. Um caso explícito `--case pair:A,B` também funciona com entradas maiores, até o limite habitual de 65.536 bytes. Preserve os trechos vazios na reprodução. A verificação compara apenas os eventos finais.

### Uma segunda marca de ordem dos bytes muda o próximo evento?

Baixe [seis casos em UTF-8](examples/bom-cases.json). [O SSE remove uma única marca de ordem dos bytes no início do fluxo](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). No caso `after-event`, a marca após o evento A faz parte do nome do próximo campo. Esse campo é ignorado. Mesmo com um corte antes da marca, a saída deve ser A e C. Veja o [relato no SDK Python](https://github.com/friendliai/friendli-python/issues/116#issuecomment-7993404194).

Rode o trecho em Python com a sua função `read(chunks)` que devolve uma lista dos textos dos eventos. A cada chamada, inicie um leitor novo, entregue os três trechos de bytes em ordem e só então sinalize o fim. Os seis casos cobrem 2.571 combinações e dispensam a instalação do Node.

```python
import json
from pathlib import Path

for case in json.loads(Path("bom-cases.json").read_text(encoding="utf-8")):
    wire = case["wire"].encode("utf-8")
    for a in range(len(wire) + 1):
        for b in range(a, len(wire) + 1):
            chunks = [wire[:a], wire[a:b], wire[b:]]
            if read(chunks) != case["data"]:
                raise AssertionError((case["id"], a, b))
```

### Amostras sintéticas

| `--fixture` | Cenário |
| --- | --- |
| `delta` (padrão) | CRLF, idiomas diferentes, emoji, JSON em várias linhas e `[DONE]` |
| `tool` | Fragmentos de JSON que formam argumentos após a remontagem |
| `edges` | BOM, CR isolado, campo de dados vazio, IDs herdados, NUL e fim incompleto |
| `cutoff` | Evento completo seguido de um evento interrompido |
| `malformed` | Evento SSE válido com valores JSON concatenados |

Use `--file caminho` em lugar de `--fixture` para preservar os bytes de um arquivo local. O limite de entrada é de 65.536 bytes. O custo de `--all-cuts` cresce de forma quadrática e o limite é de 2.048 bytes. Esse modo testa cada corte isolado e cada prefixo menor. Combinações arbitrárias de cortes e prefixos ficam de fora.

Para reproduzir o caso em outra linguagem, exporte um objeto JSON com `case` e um array `chunks` de textos em base64. Decodifique cada item separadamente, entregue os bytes ao leitor na ordem recebida e sinalize o fim do fluxo.

```sh
node bin/cli.js emit --fixture delta --case split:52
```

Na raiz do repositório, rode o [exemplo em Python 3](examples/replay.py). Só esse exemplo requer Python e usa apenas a biblioteca padrão.

```sh
node bin/cli.js emit --fixture delta --case split:52 | python3 examples/replay.py
```

O corte separa os dois bytes do `ç` em `ação`. Ao decodificar cada bloco isoladamente, cada metade vira `U+FFFD`. Um único decodificador incremental guarda o primeiro byte para a próxima leitura. O exemplo finaliza a decodificação uma única vez no fim do fluxo, confere a palavra e exibe as duas linhas a seguir sem analisar eventos SSE nem imprimir o conteúdo do fluxo.

```text
Independent decoding: two replacement characters
Incremental decoding: OK
```

O exemplo também confere o tamanho do primeiro bloco e os bytes ao redor do corte. O rótulo `split:52` sozinho não comprova onde houve a divisão. Para testar a integração opcional com Python 3.10 ou superior e Node.js 20 ou superior, use

```sh
python3 -I -B -m unittest discover -s test -p 'test_python_replay.py' -v
```

No Windows, troque `python3` por `python`. A suíte cobre cortes vizinhos, posição incorreta no rótulo e caractere final truncado. O exemplo verifica uma divisão fictícia e não autentica o conteúdo de fluxos arbitrários.

### Reproduza uma desconexão em Go

Quantos eventos o leitor deve entregar se o segundo objeto JSON já está completo, mas a conexão termina antes da linha em branco? Rode o [teste em Go](examples/replay_test.go) na raiz do projeto com Node.js 20+ e Go 1.20+.

```sh
go test -v examples/replay_test.go
```

| Plano com a amostra sintética `delta` | Eventos de dados esperados |
|---|---|
| `prefix:122@split:52` | Apenas o primeiro |
| `prefix:124@split:52` | Os dois eventos JSON |
| `split:52` ou `byte` | Os dois eventos JSON e `[DONE]` |

Os dois bytes a mais formam o CRLF que libera o segundo evento. O teste chama `emit`, decodifica cada bloco em base64 separadamente e os entrega a `io.MultiReader`. Mesmo com espaço de sobra no buffer, a primeira leitura para no meio do `ç`, no byte 52. Substitua `readData` pelo seu leitor e devolva os textos dos eventos. O exemplo cobre apenas esta amostra, incluindo o LF entre os dois campos de dados do segundo evento.

### Reproduza as mesmas leituras em Rust

Gere um módulo Rust com [o exemplo](examples/rust-replay.mjs). Escolha um arquivo novo. O gerador preserva arquivos existentes. O módulo usa apenas a biblioteca padrão do Rust e os testes podem rodar sem Node.

```sh
node examples/rust-replay.mjs delta.rs
```

Em um projeto com instalação direta da versão 0.7.2 ou posterior pelo npm, use `node node_modules/sse-shatter/examples/rust-replay.mjs delta.rs` no lugar do comando acima.

Coloque o arquivo ao lado do módulo de teste. Este exemplo usa o leitor do [Goodput](https://github.com/goodput-dev/goodput/pull/29). Substitua pelo seu leitor e recolha os textos na ordem de chegada, antes de qualquer liberação opcional de dados ao fechar a conexão.

```rust
mod delta;
use goodput_client::stream::SseParser;

#[test]
fn split_reads() {
    for case in delta::delta_cases() {
        let mut reader = SseParser::new();
        let mut got = Vec::new();
        for bytes in case.reads {
            got.extend(reader.push(bytes));
        }
        assert_eq!(got, case.expected, "{}", case.plan);
    }
}
```

Os seis casos incluem as duas desconexões acima, um corte dentro do `ç`, uma leitura vazia entre os dois bytes dessa letra, cortes entre CR e LF e a entrega byte a byte. Passe também os blocos vazios ao leitor. Teste a regra de fim de fluxo separadamente. A contagem de eventos pode estar certa mesmo com o texto corrompido, por isso o teste compara as strings.

### Leitura do relatório

O código de saída é `0` em caso de sucesso, `1` em caso de divergência ou falha do adaptador e `2` para erros de uso, de entrada ou de carregamento do módulo. `index` e `offset` começam em zero. `value` indica diferença no texto, `count` aponta uma divergência na contagem de eventos, `adapter-shape` indica formato de retorno inválido e `adapter-threw` cobre exceções e promessas rejeitadas. `--json` vale para verificações concluídas. Erros de uso vão para stderr.

**Cuidados com dados e código.** A verificação executa o adaptador com as permissões do processo Node, sem isolamento nem limite de tempo próprio. Use módulos de confiança, arquivos regulares e um limite de tempo na integração contínua. O relatório omite valores dos eventos, caminhos e mensagens de exceção. O adaptador pode gravar logs por conta própria. `emit` exporta os bytes reais e base64 é reversível. Use amostras sintéticas ao compartilhar resultados.

## Limites da verificação

A [implementação de referência](src/reference.js) lê a entrada inteira e segue as regras de emissão de eventos do [padrão HTML, seções 9.2.5 e 9.2.6](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation). Ela une linhas de dados, aceita CR, LF e CRLF, remove um BOM inicial e descarta eventos pendentes no fim do fluxo. O JSON fica intacto. A comparação cobre o resultado da leitura. Não avalia tempo de entrega, reconexão, `retry`, transporte de rede ou execução de ferramentas.

Os casos sintéticos foram inspirados em relatos de [corrupção de UTF-8 e de argumentos no jcode](https://github.com/1jehuang/jcode/issues/609) e [JSON incompleto no openai-go](https://github.com/openai/openai-go/issues/618). Esses relatos não demonstram a situação atual dos projetos. O [eventsource-parser](https://github.com/rexxars/eventsource-parser) oferece um leitor incremental e o [StreamLens](https://github.com/alexandrmotologa/streamlens) inspeciona fluxos por meio de um proxy. Aqui o foco é testar o leitor que você já usa com bytes controlados.

[Licença MIT](LICENSE)
