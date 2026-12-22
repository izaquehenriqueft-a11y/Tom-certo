# 🎵 Tom Certo — Cifra Automática

App web gratuito que **estima o tom e os acordes de uma música** direto no
navegador do celular ou do computador — pelo microfone ou a partir de um
arquivo de áudio. Sem cadastro, sem servidor: **todo o processamento acontece
no aparelho do usuário** e nenhum áudio sai dele.

Feito com HTML, CSS e JavaScript puro (sem dependências e sem etapa de build),
e instalável como PWA na tela inicial do celular.

## Funcionalidades

- 🎤 **Detector pelo microfone** — ouça a música tocando e veja o acorde
  atual, o tom estimado e a confiança da detecção em tempo real, com
  histórico dos acordes ouvidos.
- 🎵 **Análise de arquivo** — envie MP3, WAV, M4A ou OGG e receba a cifra com
  os acordes e os tempos (início–fim) de cada um, com o acorde destacado
  enquanto o áudio toca no player.
- 🎼 **Campo harmônico** do tom detectado.
- 🔀 **Transposição** da cifra por semitons (+1/−1) ou direto para outro tom.
- ✎ **Correção manual** de qualquer acorde (inclui 7, maj7, m7, sus4, dim, aug).
- 📚 **Biblioteca pessoal** — salve, abra e exclua cifras; ficam guardadas no
  navegador (localStorage).
- 📋 **Copiar cifra** em texto, pronta para colar onde quiser.
- 📱 **PWA instalável** e funcional offline depois da primeira visita.

## Como funciona

É **DSP clássico rodando no navegador**, sem separação de fontes e sem modelo
de IA treinado:

1. O áudio passa por uma **FFT** e vira um **cromagrama** (energia por classe
   de altura: C, C#, D, …), com supressão simples de harmônicos.
2. O cromagrama é comparado (similaridade de cosseno) com moldes de
   **acordes maiores e menores naturais básicos** — sem 7, maj7, sus ou dim
   na detecção automática, para reduzir falso positivo.
3. Suavização temporal e exigência de estabilidade evitam que o acorde
   fique piscando; trechos de silêncio ou evidência fraca são descartados
   em vez de virar acorde inventado.
4. O **tom** é estimado pelos perfis de Krumhansl–Schmuckler sobre o
   cromagrama acumulado, com bônus para acordes do campo harmônico e para
   tônica no início/fim da sequência.

## Limitações honestas

- Os resultados são **estimativas**, sempre exibidas com um nível de
  **confiança**. Confira de ouvido antes de confiar.
- Funciona melhor com **harmonia clara**: violão, piano ou voz com
  acompanhamento simples e pouco ruído de fundo.
- Em música com **banda cheia** (bateria, baixo, várias guitarras, efeitos),
  a precisão cai — não há separação de fontes nem IA treinada aqui.
- Acordes com extensões (7, maj7, sus4…) são detectados como o acorde
  maior/menor básico mais próximo; use a correção manual se precisar.
- A precisão de tempo dos acordes no arquivo é de cerca de 0,5 s.
- O microfone exige **contexto seguro** (HTTPS ou `localhost`) e permissão
  do navegador.

## Como rodar localmente

Não precisa instalar nada. Duas opções:

**Opção 1 — abrir o arquivo:** dê dois cliques em `index.html`.
(A análise de arquivo funciona; o microfone pode ser bloqueado pelo
navegador fora de contexto seguro.)

**Opção 2 — servidor simples** (recomendado, libera microfone e PWA):

```bash
# na pasta do projeto
python3 -m http.server 8000
# abra http://localhost:8000
```

ou, com Node:

```bash
npx serve .
```

## Como publicar no GitHub Pages

1. Crie um repositório público no GitHub (ex.: `tom-certo`).
2. Envie os arquivos deste projeto para a branch `main`.
3. No repositório, vá em **Settings → Pages**.
4. Em **Build and deployment → Source**, escolha **Deploy from a branch**,
   branch `main`, pasta `/ (root)`, e salve.
5. Em alguns minutos o app estará em
   `https://SEU-USUARIO.github.io/tom-certo/` — com HTTPS, então microfone
   e instalação como PWA funcionam.

## Estrutura do projeto

```
tom-certo/
├── index.html            # página única do app
├── css/
│   └── styles.css        # tema escuro musical, mobile-first
├── js/
│   └── app.js            # DSP (FFT/cromagrama/acordes/tom) + interface
├── icons/                # ícones do PWA (192 e 512 px)
├── manifest.webmanifest  # manifesto do PWA
├── sw.js                 # service worker (cache offline)
├── LICENSE               # MIT
└── README.md
```

## Privacidade

Nenhum áudio é enviado para servidor algum. A biblioteca de cifras fica
apenas no `localStorage` do navegador de cada usuário.

## Licença

[MIT](LICENSE) — use, copie e melhore à vontade.
