'use strict';
/* Tom Certo — Cifra Automática
 * DSP clássico no navegador: FFT -> cromagrama -> moldes de acordes
 * maiores/menores naturais básicos. Sem servidor, sem dependências.
 * Resultados são estimativas com confiança exibida.
 */

// ---------- Teoria musical básica ----------
const NOTAS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTAS_BR = { 'C#': 'C#', 'D#': 'D#', 'F#': 'F#', 'G#': 'G#', 'A#': 'A#' };

function nomeAcorde(raiz, menor) {
  return NOTAS[((raiz % 12) + 12) % 12] + (menor ? 'm' : '');
}
function nomeTom(raiz, menor) {
  return nomeAcorde(raiz, menor) + (menor ? ' (menor)' : ' (maior)');
}

// Campo harmônico: graus e qualidades (0=maior, 1=menor, 2=diminuto)
function campoHarmonico(raiz, menor) {
  const grausMaior = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  const grausMenor = ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'];
  const intervalosMaior = [0, 2, 4, 5, 7, 9, 11];
  const intervalosMenor = [0, 2, 3, 5, 7, 8, 10];
  const qualMaior = ['', 'm', 'm', '', '', 'm', 'dim'];
  const qualMenor = ['m', 'dim', '', 'm', 'm', '', ''];
  const graus = menor ? grausMenor : grausMaior;
  const intervalos = menor ? intervalosMenor : intervalosMaior;
  const qualidades = menor ? qualMenor : qualMaior;
  return graus.map((grau, i) => ({
    grau,
    acorde: NOTAS[(raiz + intervalos[i]) % 12] + qualidades[i],
  }));
}

// ---------- Cromagrama ----------
/**
 * Converte magnitudes de FFT em cromagrama de 12 classes de altura.
 * @param {Float32Array|number[]} magnitudes magnitude linear por bin
 * @param {number} sampleRate taxa de amostragem
 * @param {number} fftSize tamanho da FFT
 */
function cromagramaDeMagnitudes(magnitudes, sampleRate, fftSize) {
  const croma = new Float64Array(12);
  const binHz = sampleRate / fftSize;
  const fMin = 55;    // ~A1
  const fMax = 4000;  // acima disso é mais brilho/ruído que harmonia
  for (let bin = 1; bin < magnitudes.length; bin++) {
    const freq = bin * binHz;
    if (freq < fMin) continue;
    if (freq > fMax) break;
    const mag = magnitudes[bin];
    if (!(mag > 0)) continue;
    // Peso menor para frequências muito agudas (harmônicos distantes)
    const peso = 1 / (1 + Math.log2(freq / 220) ** 2 * 0.35);
    const midi = 69 + 12 * Math.log2(freq / 440);
    const classe = ((Math.round(midi) % 12) + 12) % 12;
    croma[classe] += mag * peso;
  }
  // Supressão simples de harmônicos: desconta parte da energia que
  // provavelmente veio da quinta e da terça acima de notas fortes.
  const limpo = new Float64Array(12);
  for (let i = 0; i < 12; i++) {
    limpo[i] = Math.max(0,
      croma[i] - 0.28 * croma[(i + 7) % 12] - 0.16 * croma[(i + 4) % 12]);
  }
  return limpo;
}

function normalizar(vetor) {
  let soma = 0;
  for (const v of vetor) soma += v;
  if (soma <= 0) return new Float64Array(12);
  const saida = new Float64Array(12);
  for (let i = 0; i < 12; i++) saida[i] = vetor[i] / soma;
  return saida;
}

// Moldes de tríades maiores/menores naturais (sem 7/maj7/sus/dim).
const MOLDES = [];
for (let raiz = 0; raiz < 12; raiz++) {
  for (const menor of [false, true]) {
    const molde = new Float64Array(12);
    molde[raiz] = 1.0;                                  // fundamental
    molde[(raiz + (menor ? 3 : 4)) % 12] = 0.85;        // terça
    molde[(raiz + 7) % 12] = 0.75;                      // quinta
    MOLDES.push({ raiz, menor, molde });
  }
}

/**
 * Compara o cromagrama com os 24 moldes (similaridade de cosseno).
 * Retorna o melhor acorde e uma confiança 0..1 baseada no placar
 * absoluto e na margem sobre o segundo colocado.
 */
function detectarAcorde(cromaBruto) {
  const croma = normalizar(cromaBruto);
  let norma = 0;
  for (const v of croma) norma += v * v;
  norma = Math.sqrt(norma);
  if (norma === 0) return null;

  const placares = MOLDES.map(({ raiz, menor, molde }) => {
    let produto = 0, normaMolde = 0;
    for (let i = 0; i < 12; i++) {
      produto += croma[i] * molde[i];
      normaMolde += molde[i] * molde[i];
    }
    return { raiz, menor, placar: produto / (norma * Math.sqrt(normaMolde)) };
  }).sort((a, b) => b.placar - a.placar);

  const [melhor, segundo] = placares;
  const margem = melhor.placar - segundo.placar;
  // Confiança: combina placar absoluto e margem; teto honesto < 1.
  const confianca = Math.max(0, Math.min(0.97,
    (melhor.placar - 0.45) * 1.1 + margem * 1.6));
  return { raiz: melhor.raiz, menor: melhor.menor, placar: melhor.placar, confianca };
}

// Perfis de Krumhansl–Schmuckler para estimar o tom.
const PERFIL_MAIOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const PERFIL_MENOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlacao(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/**
 * Estima o tom a partir do cromagrama acumulado (ponderado pelo tempo)
 * e, se houver, da sequência de acordes (bônus para tônica/dominante).
 */
function detectarTom(cromaAcumulado, segmentos) {
  const croma = normalizar(cromaAcumulado);
  const candidatos = [];
  for (let raiz = 0; raiz < 12; raiz++) {
    for (const menor of [false, true]) {
      const perfil = menor ? PERFIL_MENOR : PERFIL_MAIOR;
      const girado = perfil.map((_, i) => perfil[(i - raiz + 12) % 12]);
      let placar = correlacao(Array.from(croma), girado);
      if (segmentos && segmentos.length) {
        // Bônus: acordes do campo harmônico, tônica no início/fim.
        const campo = new Set(campoHarmonico(raiz, menor).map(g => g.acorde));
        let dentro = 0, total = 0;
        for (const s of segmentos) {
          const dur = Math.max(0.1, (s.fim ?? s.inicio + 1) - s.inicio);
          total += dur;
          if (campo.has(nomeAcorde(s.raiz, s.menor))) dentro += dur;
        }
        placar += 0.25 * (total ? dentro / total : 0);
        const primeiro = segmentos[0], ultimo = segmentos[segmentos.length - 1];
        if (primeiro.raiz === raiz && primeiro.menor === menor) placar += 0.12;
        if (ultimo.raiz === raiz && ultimo.menor === menor) placar += 0.08;
      }
      candidatos.push({ raiz, menor, placar });
    }
  }
  candidatos.sort((a, b) => b.placar - a.placar);
  const [melhor, segundo] = candidatos;
  const confianca = Math.max(0, Math.min(0.95,
    0.45 + (melhor.placar - segundo.placar) * 1.4));
  return { raiz: melhor.raiz, menor: melhor.menor, confianca };
}

// ---------- FFT radix-2 (para análise de arquivo) ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1, cwi = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cwr - im[i + k + len / 2] * cwi;
        const vi = re[i + k + len / 2] * cwi + im[i + k + len / 2] * cwr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nwr = cwr * wr - cwi * wi;
        cwi = cwr * wi + cwi * wr; cwr = nwr;
      }
    }
  }
}

/**
 * Analisa um AudioBuffer em janelas de ~0,5 s e devolve segmentos
 * de acordes mesclados + cromagrama acumulado. Roda em pedaços
 * (await) para não travar a interface.
 */
async function analisarBuffer(buffer, aoProgresso) {
  const dados = buffer.getChannelData(0);
  const canais = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const fftSize = 4096;
  const hop = 2048;
  const janelaSegundos = 0.5;
  const framesPorJanela = Math.max(1, Math.round(janelaSegundos * sampleRate / hop));

  const janela = new Float64Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    janela[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (fftSize - 1))); // Hann
  }

  const totalFrames = Math.max(0, Math.floor((dados.length - fftSize) / hop));
  const janelas = []; // {inicio, croma, energia}
  let cromaJanela = new Float64Array(12);
  let energiaJanela = 0;
  let framesNaJanela = 0;
  let inicioJanela = 0;
  const cromaTotal = new Float64Array(12);

  const fecharJanela = (fimSeg) => {
    janelas.push({ inicio: inicioJanela, fim: fimSeg, croma: cromaJanela, energia: energiaJanela });
    cromaJanela = new Float64Array(12);
    energiaJanela = 0;
    framesNaJanela = 0;
    inicioJanela = fimSeg;
  };

  for (let f = 0; f < totalFrames; f++) {
    const inicio = f * hop;
    const re = new Float64Array(fftSize);
    const im = new Float64Array(fftSize);
    let energia = 0;
    for (let i = 0; i < fftSize; i++) {
      let amostra = dados[inicio + i];
      if (canais > 1) amostra = (amostra + buffer.getChannelData(1)[inicio + i]) / 2;
      energia += amostra * amostra;
      re[i] = amostra * janela[i];
    }
    energia = Math.sqrt(energia / fftSize); // RMS
    fft(re, im);
    const magnitudes = new Float64Array(fftSize / 2);
    for (let bin = 0; bin < fftSize / 2; bin++) {
      magnitudes[bin] = Math.hypot(re[bin], im[bin]) / fftSize;
    }
    const croma = cromagramaDeMagnitudes(magnitudes, sampleRate, fftSize);
    for (let i = 0; i < 12; i++) {
      cromaJanela[i] += croma[i];
      cromaTotal[i] += croma[i];
    }
    energiaJanela += energia;
    framesNaJanela++;
    if (framesNaJanela >= framesPorJanela) {
      fecharJanela((inicio + fftSize) / sampleRate);
    }
    if (f % 120 === 0) {
      if (aoProgresso) aoProgresso(totalFrames ? f / totalFrames : 1);
      await new Promise(r => setTimeout(r, 0)); // respira
    }
  }
  if (framesNaJanela > 0) fecharJanela(buffer.duration);
  if (aoProgresso) aoProgresso(1);

  // Energia mediana para descartar silêncio/pausas.
  const energias = janelas.map(j => j.energia).sort((a, b) => a - b);
  const mediana = energias.length ? energias[Math.floor(energias.length / 2)] : 0;
  const limiar = Math.max(0.004, mediana * 0.22);

  const segmentos = [];
  for (const j of janelas) {
    if (j.energia < limiar) continue; // silêncio: não inventa acorde
    const det = detectarAcorde(j.croma);
    if (!det || det.placar < 0.52) continue; // evidência fraca
    const ultimo = segmentos[segmentos.length - 1];
    if (ultimo && ultimo.raiz === det.raiz && ultimo.menor === det.menor
        && j.inicio - ultimo.fim < 1.2) {
      ultimo.fim = j.fim;
      ultimo.confianca = Math.max(ultimo.confianca, det.confianca);
    } else {
      segmentos.push({
        inicio: j.inicio, fim: j.fim,
        raiz: det.raiz, menor: det.menor, sufixo: '',
        confianca: det.confianca, manual: false,
      });
    }
  }
  return { segmentos, cromaTotal, duracao: buffer.duration };
}

// ---------- Estado da cifra ----------
const estado = {
  titulo: '',
  tom: null,          // {raiz, menor, confianca}
  segmentos: [],      // {inicio, fim, raiz, menor, sufixo, confianca, manual}
  deslocamento: 0,    // semitons transpostos (para exibição)
};

const $ = (id) => document.getElementById(id);
const fmtTempo = (s) => {
  s = Math.max(0, Math.round(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
const pct = (v) => Math.round(v * 100) + '%';

function acordeExibido(seg) {
  return NOTAS[((seg.raiz + estado.deslocamento) % 12 + 12) % 12]
    + (seg.sufixo !== undefined && seg.sufixo !== '' ? seg.sufixo : (seg.menor ? 'm' : ''));
}
function tomExibido() {
  if (!estado.tom) return null;
  return {
    raiz: ((estado.tom.raiz + estado.deslocamento) % 12 + 12) % 12,
    menor: estado.tom.menor,
  };
}

function renderizarCifra() {
  const secao = $('secao-cifra');
  if (!estado.segmentos.length) { secao.hidden = true; return; }
  secao.hidden = false;
  $('titulo-cifra').value = estado.titulo || '';

  const tom = tomExibido();
  $('tom-cifra').textContent = tom ? nomeTom(tom.raiz, tom.menor) : '—';
  $('confianca-tom').textContent = estado.tom
    ? '(confiança ' + pct(estado.tom.confianca) + ')' : '';
  $('deslocamento').textContent = estado.deslocamento
    ? (estado.deslocamento > 0 ? '+' : '') + estado.deslocamento + ' semitons' : '';

  const caixa = $('cifra');
  caixa.innerHTML = '';
  estado.segmentos.forEach((seg, indice) => {
    const botao = document.createElement('button');
    botao.className = 'segmento' + (seg.manual ? ' manual' : '');
    botao.dataset.indice = indice;
    botao.title = 'Confiança ' + pct(seg.confianca) + ' — toque para corrigir';
    botao.innerHTML = '<span class="acorde"></span><span class="tempo"></span>';
    botao.querySelector('.acorde').textContent = acordeExibido(seg);
    botao.querySelector('.tempo').textContent =
      fmtTempo(seg.inicio) + (seg.fim > seg.inicio ? '–' + fmtTempo(seg.fim) : '');
    botao.addEventListener('click', () => abrirCorrecao(indice));
    caixa.appendChild(botao);
  });

  const campo = $('campo-harmonico');
  campo.innerHTML = '';
  if (tom) {
    for (const { grau, acorde } of campoHarmonico(tom.raiz, tom.menor)) {
      const div = document.createElement('div');
      div.className = 'grau';
      div.innerHTML = '<b></b><span></span>';
      div.querySelector('b').textContent = grau;
      div.querySelector('span').textContent = acorde;
      campo.appendChild(div);
    }
  }
  sincronizarSelectTom();
}

function sincronizarSelectTom() {
  const select = $('select-tom');
  const tom = tomExibido();
  select.innerHTML = '';
  for (let raiz = 0; raiz < 12; raiz++) {
    const op = document.createElement('option');
    op.value = raiz;
    op.textContent = nomeAcorde(raiz, tom ? tom.menor : false);
    select.appendChild(op);
  }
  if (tom) select.value = tom.raiz;
}

function definirCifra(titulo, segmentos, tom) {
  estado.titulo = titulo || '';
  estado.segmentos = segmentos;
  estado.tom = tom;
  estado.deslocamento = 0;
  renderizarCifra();
  $('secao-cifra').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Transposição
$('btn-mais').addEventListener('click', () => { estado.deslocamento++; renderizarCifra(); });
$('btn-menos').addEventListener('click', () => { estado.deslocamento--; renderizarCifra(); });
$('select-tom').addEventListener('change', (e) => {
  if (!estado.tom) return;
  const alvo = Number(e.target.value);
  let delta = alvo - estado.tom.raiz;
  delta = ((delta % 12) + 12) % 12;
  if (delta > 6) delta -= 12; // caminho mais curto
  estado.deslocamento = delta;
  renderizarCifra();
});
$('titulo-cifra').addEventListener('input', (e) => { estado.titulo = e.target.value; });

// ---------- Correção manual ----------
let indiceCorrecao = -1;
function abrirCorrecao(indice) {
  indiceCorrecao = indice;
  const seg = estado.segmentos[indice];
  const nota = $('correcao-nota');
  nota.innerHTML = '';
  NOTAS.forEach((n, i) => {
    const op = document.createElement('option');
    op.value = i; op.textContent = n;
    nota.appendChild(op);
  });
  nota.value = ((seg.raiz + estado.deslocamento) % 12 + 12) % 12;
  $('correcao-tipo').value = seg.sufixo || (seg.menor ? 'm' : '');
  $('dialogo-correcao').showModal();
}
$('btn-confirmar-correcao').addEventListener('click', () => {
  if (indiceCorrecao < 0) return;
  const seg = estado.segmentos[indiceCorrecao];
  const raizExibida = Number($('correcao-nota').value);
  seg.raiz = ((raizExibida - estado.deslocamento) % 12 + 12) % 12;
  seg.sufixo = $('correcao-tipo').value;
  seg.menor = seg.sufixo === 'm' || seg.sufixo === 'm7';
  seg.manual = true;
  seg.confianca = 1;
  renderizarCifra();
});

// ---------- Copiar cifra ----------
$('btn-copiar').addEventListener('click', async () => {
  const tom = tomExibido();
  const linhas = [
    (estado.titulo || 'Cifra') + (tom ? ' — Tom: ' + nomeTom(tom.raiz, tom.menor) : ''),
    estado.segmentos.map(s => acordeExibido(s)).join('  '),
    '',
    estado.segmentos.map(s => fmtTempo(s.inicio) + '  ' + acordeExibido(s)).join('\n'),
  ];
  try {
    await navigator.clipboard.writeText(linhas.join('\n'));
    mostrarMsgCifra('Cifra copiada!');
  } catch {
    mostrarMsgCifra('Não consegui copiar automaticamente neste navegador.');
  }
});
function mostrarMsgCifra(texto) {
  const el = $('msg-cifra');
  el.textContent = texto;
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 3500);
}

// ---------- Biblioteca (localStorage) ----------
const CHAVE_BIBLIOTECA = 'tom-certo-biblioteca-v1';
function lerBiblioteca() {
  try { return JSON.parse(localStorage.getItem(CHAVE_BIBLIOTECA)) || []; }
  catch { return []; }
}
function gravarBiblioteca(lista) {
  localStorage.setItem(CHAVE_BIBLIOTECA, JSON.stringify(lista));
}
function renderizarBiblioteca() {
  const lista = lerBiblioteca();
  const ul = $('biblioteca');
  ul.innerHTML = '';
  $('biblioteca-vazia').hidden = lista.length > 0;
  lista.forEach((item, indice) => {
    const li = document.createElement('li');
    const info = document.createElement('div');
    info.className = 'info';
    const titulo = document.createElement('b');
    titulo.textContent = item.titulo || 'Sem título';
    const detalhe = document.createElement('small');
    detalhe.textContent = (item.tom ? 'Tom ' + nomeTom(item.tom.raiz, item.tom.menor) + ' · ' : '')
      + item.segmentos.length + ' acordes · '
      + new Date(item.salvoEm).toLocaleDateString('pt-BR');
    info.append(titulo, detalhe);

    const abrir = document.createElement('button');
    abrir.className = 'btn pequeno primario';
    abrir.textContent = 'Abrir';
    abrir.addEventListener('click', () => {
      definirCifra(item.titulo, JSON.parse(JSON.stringify(item.segmentos)), item.tom);
    });

    const excluir = document.createElement('button');
    excluir.className = 'btn pequeno';
    excluir.textContent = 'Excluir';
    excluir.addEventListener('click', () => {
      const atual = lerBiblioteca();
      atual.splice(indice, 1);
      gravarBiblioteca(atual);
      renderizarBiblioteca();
    });

    li.append(info, abrir, excluir);
    ul.appendChild(li);
  });
}
$('btn-salvar').addEventListener('click', () => {
  if (!estado.segmentos.length) return;
  const tom = tomExibido();
  const lista = lerBiblioteca();
  lista.unshift({
    titulo: estado.titulo || 'Sem título',
    tom: tom ? { raiz: tom.raiz, menor: tom.menor, confianca: estado.tom.confianca } : null,
    // Salva já transposto, para abrir do jeito que está na tela.
    segmentos: estado.segmentos.map(s => ({
      ...s,
      raiz: ((s.raiz + estado.deslocamento) % 12 + 12) % 12,
    })),
    salvoEm: Date.now(),
  });
  gravarBiblioteca(lista);
  renderizarBiblioteca();
  mostrarMsgCifra('Salvo na biblioteca!');
});

// ---------- Microfone ----------
const mic = {
  ativo: false,
  stream: null,
  contexto: null,
  analisador: null,
  raf: 0,
  cromaSuave: new Float64Array(12),
  cromaTotal: new Float64Array(12),
  historico: [],       // {raiz, menor, inicio}
  candidato: null,
  candidatoDesde: 0,
  atual: null,
  inicioEm: 0,
};

function mostrarErroMic(texto) {
  const el = $('erro-mic');
  el.textContent = texto;
  el.hidden = !texto;
}

async function alternarMic() {
  if (mic.ativo) { pararMic(); return; }
  mostrarErroMic('');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    mostrarErroMic('Este navegador não libera o microfone. Use um navegador atual (Chrome, Edge, Safari) e uma página segura (https ou localhost).');
    return;
  }
  try {
    mic.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    mostrarErroMic('Não consegui acessar o microfone. Confira a permissão do navegador e tente de novo.');
    return;
  }
  mic.contexto = new (window.AudioContext || window.webkitAudioContext)();
  const fonte = mic.contexto.createMediaStreamSource(mic.stream);
  mic.analisador = mic.contexto.createAnalyser();
  mic.analisador.fftSize = 8192;
  mic.analisador.smoothingTimeConstant = 0.55;
  fonte.connect(mic.analisador);
  mic.ativo = true;
  mic.inicioEm = performance.now();
  $('btn-mic').textContent = 'Parar de ouvir';
  $('btn-limpar-mic').disabled = false;
  loopMic();
}

function pararMic() {
  mic.ativo = false;
  cancelAnimationFrame(mic.raf);
  if (mic.stream) mic.stream.getTracks().forEach(t => t.stop());
  if (mic.contexto) mic.contexto.close();
  mic.stream = mic.contexto = mic.analisador = null;
  $('btn-mic').textContent = 'Começar a ouvir';
}

function loopMic() {
  if (!mic.ativo) return;
  mic.raf = requestAnimationFrame(loopMic);
  const analisador = mic.analisador;
  const dadosDb = new Float32Array(analisador.frequencyBinCount);
  analisador.getFloatFrequencyData(dadosDb);
  const magnitudes = new Float64Array(dadosDb.length);
  let energia = 0;
  for (let i = 0; i < dadosDb.length; i++) {
    magnitudes[i] = Math.pow(10, dadosDb[i] / 20);
    energia += magnitudes[i];
  }
  const croma = cromagramaDeMagnitudes(magnitudes, mic.contexto.sampleRate, analisador.fftSize);
  // Suavização temporal (média móvel exponencial)
  for (let i = 0; i < 12; i++) {
    mic.cromaSuave[i] = mic.cromaSuave[i] * 0.82 + croma[i] * 0.18;
    mic.cromaTotal[i] += croma[i];
  }

  const agora = performance.now();
  const det = energia > 0.02 ? detectarAcorde(mic.cromaSuave) : null;
  if (!det || det.placar < 0.55) {
    $('acorde-atual').textContent = '—';
    $('barra-confianca').style.width = '0%';
    $('texto-confianca').textContent = 'confiança — (som fraco ou confuso)';
    mic.candidato = null;
    return;
  }

  $('acorde-atual').textContent = nomeAcorde(det.raiz, det.menor);
  $('barra-confianca').style.width = pct(det.confianca);
  $('texto-confianca').textContent = 'confiança ' + pct(det.confianca);

  // Só entra no histórico se ficar estável por ~0,45 s.
  const chave = det.raiz + (det.menor ? 'm' : '');
  if (!mic.candidato || mic.candidato.chave !== chave) {
    mic.candidato = { chave, raiz: det.raiz, menor: det.menor, confianca: det.confianca };
    mic.candidatoDesde = agora;
  } else if (agora - mic.candidatoDesde > 450) {
    const ultimo = mic.historico[mic.historico.length - 1];
    if (!ultimo || ultimo.raiz !== det.raiz || ultimo.menor !== det.menor) {
      mic.historico.push({
        raiz: det.raiz, menor: det.menor,
        inicio: (agora - mic.inicioEm) / 1000,
        confianca: det.confianca,
      });
      renderizarHistoricoMic();
    }
    mic.candidatoDesde = agora; // evita repetir sem parar
  }

  // Tom estimado a partir de tudo que já foi ouvido.
  if (mic.historico.length >= 2) {
    const segmentos = mic.historico.map((h, i) => ({
      ...h,
      fim: mic.historico[i + 1] ? mic.historico[i + 1].inicio : h.inicio + 2,
    }));
    const tom = detectarTom(mic.cromaTotal, segmentos);
    $('tom-mic').textContent = nomeTom(tom.raiz, tom.menor)
      + ' (' + pct(tom.confianca) + ')';
    $('btn-usar-mic').disabled = false;
  }
}

function renderizarHistoricoMic() {
  const caixa = $('historico-mic');
  caixa.innerHTML = '';
  for (const h of mic.historico.slice(-24)) {
    const span = document.createElement('span');
    span.textContent = nomeAcorde(h.raiz, h.menor);
    caixa.appendChild(span);
  }
}

$('btn-mic').addEventListener('click', alternarMic);
$('btn-limpar-mic').addEventListener('click', () => {
  mic.historico = [];
  mic.cromaSuave = new Float64Array(12);
  mic.cromaTotal = new Float64Array(12);
  mic.inicioEm = performance.now();
  $('tom-mic').textContent = '—';
  $('btn-usar-mic').disabled = true;
  renderizarHistoricoMic();
});
$('btn-usar-mic').addEventListener('click', () => {
  if (mic.historico.length < 1) return;
  const segmentos = mic.historico.map((h, i) => ({
    inicio: h.inicio,
    fim: mic.historico[i + 1] ? mic.historico[i + 1].inicio : h.inicio + 2,
    raiz: h.raiz, menor: h.menor, sufixo: '',
    confianca: h.confianca, manual: false,
  }));
  const tom = detectarTom(mic.cromaTotal, segmentos);
  definirCifra('Cifra do microfone', segmentos, tom);
});

// ---------- Arquivo de áudio ----------
$('input-arquivo').addEventListener('change', async (evento) => {
  const arquivo = evento.target.files[0];
  if (!arquivo) return;
  $('erro-arquivo').hidden = true;
  $('nome-arquivo').textContent = arquivo.name;
  $('progresso').hidden = false;
  $('barra-progresso').style.width = '0%';
  $('texto-progresso').textContent = 'Lendo o arquivo…';

  const player = $('player');
  player.src = URL.createObjectURL(arquivo);
  player.hidden = false;

  try {
    const contexto = new (window.AudioContext || window.webkitAudioContext)();
    const bytes = await arquivo.arrayBuffer();
    const buffer = await contexto.decodeAudioData(bytes);
    await contexto.close();

    $('texto-progresso').textContent = 'Analisando acordes…';
    const { segmentos, cromaTotal } = await analisarBuffer(buffer, (p) => {
      $('barra-progresso').style.width = pct(p);
    });
    $('progresso').hidden = true;

    if (!segmentos.length) {
      const el = $('erro-arquivo');
      el.textContent = 'Não encontrei acordes com evidência suficiente nesse áudio. '
        + 'Tente um trecho com harmonia mais clara (violão/piano) ou menos ruído.';
      el.hidden = false;
      return;
    }
    const tom = detectarTom(cromaTotal, segmentos);
    const titulo = arquivo.name.replace(/\.[^.]+$/, '');
    definirCifra(titulo, segmentos, tom);
  } catch (erro) {
    $('progresso').hidden = true;
    const el = $('erro-arquivo');
    el.textContent = 'Não consegui ler esse arquivo. Confira se é um áudio válido (MP3, WAV, M4A ou OGG).';
    el.hidden = false;
  }
});

// Destaca o acorde que está tocando no player.
$('player').addEventListener('timeupdate', (evento) => {
  const t = evento.target.currentTime;
  document.querySelectorAll('.segmento').forEach((el, i) => {
    const seg = estado.segmentos[i];
    el.classList.toggle('tocando', !!seg && t >= seg.inicio && t < seg.fim);
  });
});

// ---------- Início ----------
renderizarBiblioteca();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* PWA é opcional */ });
}
