import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ============================================================================
// 1. CONFIGURAÇÃO DO SUPABASE
// ----------------------------------------------------------------------------
// Onde pegar (não invente valores):
//   Supabase Dashboard -> seu projeto -> Settings -> API
//   - Project URL  -> cole em SUPABASE_URL  (ex.: https://abcdefgh.supabase.co)
//   - anon public  -> cole em SUPABASE_ANON_KEY (chave ANON/PÚBLICA)
// IMPORTANTE: use SOMENTE a chave "anon public". NUNCA cole a chave
// "service_role" (secreta) aqui: este arquivo é público no GitHub Pages.
// Sem preencher, a árvore abre em modo de visualização (offline) e os
// botões de salvar mostram o aviso de configuração. Rode primeiro o
// arquivo supabase_setup.sql no SQL Editor do Supabase (ver README.md).
// ============================================================================
const SUPABASE_URL = 'https://dxhpqxxlpfkfascjmoho.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR4aHBxeHhscGZrZmFzY2ptb2hvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5NDExNTIsImV4cCI6MjExMjUxNzE1Mn0.NmTk_fsBZMN_7WsmMBbw9LLv4iQOEQDIE2ixm9QtefA';

let supabase = null;
try {
  if (!SUPABASE_URL.includes('SEU-PROJETO')) {
    supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
} catch (e) {
  console.warn('Supabase aguardando configuração:', e);
}

// ============================================================================
// 2. ESTADO GLOBAL DA APLICAÇÃO
// ============================================================================
const state = {
  autoRotate: true,
  isUserInteracting: false,
  resumeTimer: null,
  bolinhasData: new Map(),   // id (1..40) -> registro do banco
  presentesData: new Map(),  // id (1..12) -> registro do banco
  bolinhasMeshes: [],        // referências 3D para Raycasting
  presentesMeshes: [],       // referências 3D para Raycasting
  piscaLuzes: [],            // array de pontos luminosos com fase própria
  selectedBolinhaId: null,
  selectedPresenteId: null,
  ultimoWhatsAppPayload: null
};

// ============================================================================
// 3. INICIALIZAÇÃO DA CENA 3D REALISTA (THREE.JS)
// ============================================================================
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x04110b, 0.032);

const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.1,
  100
);
camera.position.set(0, 5.2, 14.5);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
container.appendChild(renderer.domElement);

// Controles OrbitControls (Rotação 360° manual com pausa/retomada)
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.minDistance = 6.5;
controls.maxDistance = 22;
controls.minPolarAngle = 0.25;
controls.maxPolarAngle = Math.PI / 2 - 0.03; // Impede atravessar o chão
controls.target.set(0, 4.3, 0);

controls.addEventListener('start', () => {
  state.isUserInteracting = true;
  clearTimeout(state.resumeTimer);
});

controls.addEventListener('end', () => {
  clearTimeout(state.resumeTimer);
  state.resumeTimer = setTimeout(() => {
    state.isUserInteracting = false;
  }, 2200); // Retoma rotação suave 2.2s após soltar
});

// ============================================================================
// 4. ILUMINAÇÃO AMBIENTE E DIRETA
// ============================================================================
const hemiLight = new THREE.HemisphereLight(0xffe8b3, 0x062114, 0.75);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff1d6, 1.6);
dirLight.position.set(8, 15, 10);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.near = 1;
dirLight.shadow.camera.far = 35;
const d = 9;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
scene.add(dirLight);

// Chão reflexivo natalino
const floorGeo = new THREE.CircleGeometry(18, 64);
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x05160e,
  roughness: 0.35,
  metalness: 0.45
});
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Grupo principal que gira em 360°
const treeGroup = new THREE.Group();
scene.add(treeGroup);

// ============================================================================
// 5. CONSTRUÇÃO DA ÁRVORE 3D VOLUMOSA (GALHOS E AGULHAS NATURAIS)
// ============================================================================
// Gerador pseudo-aleatório determinístico para que todos os usuários vejam
// exatamente a mesma árvore e as mesmas 40 posições orgânicas!
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261225);

// Tronco texturizado
const trunkGeo = new THREE.CylinderGeometry(0.28, 0.58, 2.2, 20);
const trunkMat = new THREE.MeshStandardMaterial({
  color: 0x3b2314,
  roughness: 0.92
});
const trunk = new THREE.Mesh(trunkGeo, trunkMat);
trunk.position.y = 1.1;
trunk.castShadow = true;
trunk.receiveShadow = true;
treeGroup.add(trunk);

// Folhagem densa construída com centenas de tufos de galhos irregulares
const foliageGroup = new THREE.Group();
treeGroup.add(foliageGroup);

const leafColors = [0x0b3d22, 0x0f4d2b, 0x082e19, 0x135933];
const leafMaterials = leafColors.map(
  (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72, metalness: 0.05 })
);

const TREE_BASE_Y = 1.35;
const TREE_HEIGHT = 7.2;
const TREE_MAX_RADIUS = 3.15;

// Camadas densas de galhos volumosos com variação orgânica
const totalBranchClusters = 420;
const clusterGeo = new THREE.ConeGeometry(0.46, 1.15, 7);

for (let i = 0; i < totalBranchClusters; i++) {
  const t = i / totalBranchClusters; // 0 na base -> 1 no topo
  const y = TREE_BASE_Y + t * TREE_HEIGHT;
  const maxR = TREE_MAX_RADIUS * Math.pow(1 - t, 0.85) + 0.12;
  const angle = i * 2.39996 + (rand() - 0.5) * 0.45; // Ângulo áureo + ruído
  const radius = maxR * (0.45 + 0.55 * rand());

  const mat = leafMaterials[Math.floor(rand() * leafMaterials.length)];
  const branch = new THREE.Mesh(clusterGeo, mat);

  branch.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);

  // Inclina o galho para fora e levemente para baixo (peso natural)
  const dirOut = new THREE.Vector3(Math.cos(angle), -0.25 + t * 0.35, Math.sin(angle)).normalize();
  branch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirOut);
  branch.rotateZ((rand() - 0.5) * 0.4);

  const scale = (1.15 - t * 0.65) * (0.8 + rand() * 0.45);
  branch.scale.set(scale, scale * (0.9 + rand() * 0.35), scale);

  branch.castShadow = true;
  branch.receiveShadow = true;
  foliageGroup.add(branch);
}

// ============================================================================
// 6. ESTRELA LUMINOSA NO TOPO (PULSAÇÃO CONTÍNUA COMO ESTRELA REAL)
// ============================================================================
function createStarGeometry() {
  const shape = new THREE.Shape();
  const points = 5;
  const outerR = 0.62;
  const innerR = 0.26;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 3
  });
  extrude.center();
  return extrude;
}

const starMat = new THREE.MeshStandardMaterial({
  color: 0xffe066,
  emissive: 0xffb703,
  emissiveIntensity: 1.8,
  roughness: 0.2,
  metalness: 0.85
});
const starMesh = new THREE.Mesh(createStarGeometry(), starMat);
starMesh.position.set(0, TREE_BASE_Y + TREE_HEIGHT + 0.42, 0);
treeGroup.add(starMesh);

// Luz pontual emanada pela estrela sobre o topo da árvore
const starLight = new THREE.PointLight(0xffcf48, 4.5, 9, 1.5);
starLight.position.copy(starMesh.position);
treeGroup.add(starLight);

// ============================================================================
// 7. PISCA-PISCAS COLORIDOS DISTRIBUÍDOS PELOS GALHOS
// ============================================================================
const bulbPalette = [0xff3b30, 0xffcc00, 0x34c759, 0x00c7be, 0xff2d55, 0x5856d6];
const bulbGeo = new THREE.SphereGeometry(0.068, 12, 12);
const totalBulbs = 110;

for (let i = 0; i < totalBulbs; i++) {
  const t = 0.04 + rand() * 0.91;
  const y = TREE_BASE_Y + t * TREE_HEIGHT;
  const maxR = TREE_MAX_RADIUS * Math.pow(1 - t, 0.84) + 0.16;
  const angle = rand() * Math.PI * 2;
  const r = maxR * (0.86 + rand() * 0.2);

  const colorHex = bulbPalette[i % bulbPalette.length];
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 1.5,
    roughness: 0.2
  });

  const bulb = new THREE.Mesh(bulbGeo, mat);
  bulb.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
  treeGroup.add(bulb);

  // Algumas lâmpadas emitem luz real nos galhos vizinhos (otimizado para 60fps)
  let pointLight = null;
  if (i % 9 === 0) {
    pointLight = new THREE.PointLight(colorHex, 1.1, 3.2, 2);
    pointLight.position.copy(bulb.position);
    treeGroup.add(pointLight);
  }

  state.piscaLuzes.push({
    mesh: bulb,
    light: pointLight,
    speed: 1.4 + rand() * 2.8,
    phase: rand() * Math.PI * 2
  });
}

// ============================================================================
// 8. EXATAMENTE 40 BOLINHAS INTERATIVAS (DISTRIBUIÇÃO IRREGULAR E ORGÂNICA)
// ============================================================================
const bolinhaColors = [0xd62828, 0xf77f00, 0xfcbf49, 0x2a9d8f, 0xe63946, 0xb5179e, 0xd4af37];
const bolinhaGeo = new THREE.SphereGeometry(0.24, 32, 32);
const capGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.09, 12);
const capMat = new THREE.MeshStandardMaterial({ color: 0xf5c84c, metalness: 0.9, roughness: 0.2 });

// ============================================================================
// TELA ESFÉRICA INTERNA (EFEITO "BOLA DE CRISTAL" / ESFERA DIGITAL)
// ----------------------------------------------------------------------------
// A foto/vídeo NÃO vai na casca da bolinha (isso embrulhava a imagem ao
// redor da esfera e distorcia tudo). Ela vai numa calota esférica menor,
// DENTRO da bolinha de vidro, virada para fora da árvore:
//  - a calota cobre a frente da bolinha (thetaLength ~109°, a borda fica
//    levemente atrás da silhueta), então a imagem inteira aparece na
//    frente, acompanhando a curvatura da esfera;
//  - o UV é projetado no plano da tela (ortográfico): o centro da foto
//    fica no centro da calota e as bordas curvam para trás — como uma
//    TV curva / esfera digital, sem o "pinçamento" do UV esférico padrão;
//  - por trás da tela há uma esfera escura (fundo), para a bolinha não
//    ficar oca/transparente quando vista por trás durante a rotação.
// ============================================================================
const TELA_RAIO = 0.205;
const TELA_ABERTURA = 1.9; // radianos a partir do polo (~109°)
const telaGeo = new THREE.SphereGeometry(TELA_RAIO, 48, 32, 0, Math.PI * 2, 0, TELA_ABERTURA);
telaGeo.rotateX(Math.PI / 2); // polo da calota (+Y) passa a apontar para +Z (frente da bolinha)
{
  // Projeção planar do UV: u/v vêm da posição x/y na face da tela.
  const pos = telaGeo.attributes.position;
  const uv = telaGeo.attributes.uv;
  const meiaCorda = TELA_RAIO * Math.sin(TELA_ABERTURA);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(
      i,
      0.5 + pos.getX(i) / (2 * meiaCorda),
      0.5 + pos.getY(i) / (2 * meiaCorda)
    );
  }
  uv.needsUpdate = true;
}
const fundoGeo = new THREE.SphereGeometry(0.19, 24, 24);

const placedPositions = [];

for (let id = 1; id <= 40; id++) {
  let pos = new THREE.Vector3();
  let tries = 0;

  // Garante distribuição natural sem simetria e sem sobreposição entre bolinhas
  while (tries < 80) {
    const t = 0.07 + Math.pow(rand(), 0.88) * 0.84;
    const y = TREE_BASE_Y + t * TREE_HEIGHT;
    const coneR = TREE_MAX_RADIUS * Math.pow(1 - t, 0.84) + 0.22;
    const theta = rand() * Math.PI * 2;
    const r = coneR * (0.9 + rand() * 0.14);

    pos.set(Math.cos(theta) * r, y, Math.sin(theta) * r);

    const tooClose = placedPositions.some((p) => p.distanceTo(pos) < 0.68);
    if (!tooClose) break;
    tries++;
  }
  placedPositions.push(pos.clone());

  const baseColor = bolinhaColors[id % bolinhaColors.length];
  // MeshPhysicalMaterial (com clearcoat): brilho de enfeite quando vazia
  // e vidro colorido transparente quando há foto/vídeo dentro.
  const mat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    roughness: 0.18,
    metalness: 0.72,
    clearcoat: 1,
    clearcoatRoughness: 0.12
  });

  const mesh = new THREE.Mesh(bolinhaGeo, mat);
  mesh.position.copy(pos);
  mesh.castShadow = true;
  mesh.userData = { tipo: 'bolinha', id, baseColor };

  // Pino dourado superior da bolinha
  const cap = new THREE.Mesh(capGeo, capMat);
  cap.position.y = 0.25;
  mesh.add(cap);

  // Tela esférica interna + fundo escuro (efeito bola de cristal).
  // Ficam escondidos até a bolinha receber foto/vídeo.
  const fundo = new THREE.Mesh(
    fundoGeo,
    new THREE.MeshBasicMaterial({ color: 0x0a0f0d })
  );
  fundo.visible = false;
  mesh.add(fundo);

  const tela = new THREE.Mesh(
    telaGeo,
    new THREE.MeshBasicMaterial({ toneMapped: false })
  );
  tela.visible = false;
  mesh.add(tela);

  mesh.userData.fundo = fundo;
  mesh.userData.tela = tela;

  // Orienta a frente da bolinha para fora da árvore (para fotos ficarem visíveis!)
  mesh.lookAt(pos.x * 2, pos.y, pos.z * 2);

  treeGroup.add(mesh);
  state.bolinhasMeshes.push(mesh);
}

// ============================================================================
// 9. CAIXINHAS DE PRESENTE NA BASE (AMIGO SECRETO COM FITAS E LAÇOS)
// ============================================================================
function createGiftBox(id, pos, size, boxColor, ribbonColor) {
  const group = new THREE.Group();
  group.position.copy(pos);
  group.rotation.y = rand() * Math.PI * 2;

  const boxGeo = new THREE.BoxGeometry(size.w, size.h, size.d);
  const boxMat = new THREE.MeshStandardMaterial({
    color: boxColor,
    roughness: 0.45,
    metalness: 0.15
  });
  const boxMesh = new THREE.Mesh(boxGeo, boxMat);
  boxMesh.position.y = size.h / 2;
  boxMesh.castShadow = true;
  boxMesh.receiveShadow = true;
  boxMesh.userData = { tipo: 'presente', id };
  group.add(boxMesh);

  // Fitas cruzadas
  const ribMat = new THREE.MeshStandardMaterial({
    color: ribbonColor,
    roughness: 0.25,
    metalness: 0.65
  });
  const rib1 = new THREE.Mesh(
    new THREE.BoxGeometry(size.w + 0.03, size.h + 0.02, 0.11),
    ribMat
  );
  rib1.position.y = size.h / 2;
  rib1.userData = { tipo: 'presente', id };
  group.add(rib1);

  const rib2 = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, size.h + 0.02, size.d + 0.03),
    ribMat
  );
  rib2.position.y = size.h / 2;
  rib2.userData = { tipo: 'presente', id };
  group.add(rib2);

  // Laço 3D no topo
  const bowGeo = new THREE.TorusGeometry(0.14, 0.04, 10, 20);
  const bow1 = new THREE.Mesh(bowGeo, ribMat);
  bow1.position.set(-0.09, size.h + 0.09, 0);
  bow1.rotation.y = 0.4;
  bow1.userData = { tipo: 'presente', id };
  group.add(bow1);

  const bow2 = new THREE.Mesh(bowGeo, ribMat);
  bow2.position.set(0.09, size.h + 0.09, 0);
  bow2.rotation.y = -0.4;
  bow2.userData = { tipo: 'presente', id };
  group.add(bow2);

  treeGroup.add(group);
  state.presentesMeshes.push(boxMesh, rib1, rib2, bow1, bow2);
}

const giftConfigs = [
  { pos: new THREE.Vector3(1.65, 0, 1.45), size: { w: 0.9, h: 0.75, d: 0.9 }, c: 0xc92a2a, r: 0xf5c84c },
  { pos: new THREE.Vector3(-1.75, 0, 1.35), size: { w: 1.05, h: 0.65, d: 0.85 }, c: 0x1b4332, r: 0xf5c84c },
  { pos: new THREE.Vector3(0.45, 0, 2.15), size: { w: 0.75, h: 0.85, d: 0.75 }, c: 0xd4af37, r: 0xc92a2a },
  { pos: new THREE.Vector3(-0.65, 0, 2.05), size: { w: 0.82, h: 0.58, d: 0.82 }, c: 0x9b2226, r: 0xffffff },
  { pos: new THREE.Vector3(2.15, 0, -0.55), size: { w: 0.95, h: 0.7, d: 0.95 }, c: 0x0f4c5c, r: 0xf5c84c },
  { pos: new THREE.Vector3(-2.15, 0, -0.65), size: { w: 0.88, h: 0.8, d: 0.88 }, c: 0xae2012, r: 0xfcbf49 },
  { pos: new THREE.Vector3(1.35, 0, -1.85), size: { w: 1.0, h: 0.68, d: 0.8 }, c: 0x2d6a4f, r: 0xe63946 },
  { pos: new THREE.Vector3(-1.35, 0, -1.9), size: { w: 0.85, h: 0.78, d: 0.85 }, c: 0xf5c84c, r: 0x9b2226 },
  { pos: new THREE.Vector3(0.0, 0, -2.25), size: { w: 0.92, h: 0.62, d: 0.92 }, c: 0x800f2f, r: 0xf5c84c },
  { pos: new THREE.Vector3(2.45, 0, 0.65), size: { w: 0.68, h: 0.55, d: 0.68 }, c: 0xe09f3e, r: 0x540b0e },
  { pos: new THREE.Vector3(-2.45, 0, 0.55), size: { w: 0.72, h: 0.6, d: 0.72 }, c: 0xc92a2a, r: 0xf5c84c },
  { pos: new THREE.Vector3(0.95, 0, 1.35), size: { w: 0.62, h: 0.5, d: 0.62 }, c: 0x1d3557, r: 0xf5c84c }
];

giftConfigs.forEach((cfg, idx) => createGiftBox(idx + 1, cfg.pos, cfg.size, cfg.c, cfg.r));

// ============================================================================
// 10. APLICAÇÃO DE FOTO OU VÍDEO NA TEXTURA DA BOLINHA 3D
// ============================================================================
const textureLoader = new THREE.TextureLoader();
textureLoader.setCrossOrigin('anonymous');

function pararVideoDaBolinha(mesh) {
  const video = mesh.userData.videoEl;
  if (video) {
    try { video.pause(); } catch (e) {}
    video.removeAttribute('src');
    try { video.load(); } catch (e) {}
    mesh.userData.videoEl = null;
  }
}

function aplicarMidiaNaBolinha3D(id, reg) {
  const mesh = state.bolinhasMeshes.find((m) => m.userData.id === id);
  if (!mesh) return;

  const tela = mesh.userData.tela;
  const fundo = mesh.userData.fundo;

  if (!reg || !reg.ocupada || !reg.media_url) {
    // Restaura enfeite colorido original (sem tela)
    pararVideoDaBolinha(mesh);
    if (tela) { tela.visible = false; tela.material.map = null; tela.material.needsUpdate = true; }
    if (fundo) fundo.visible = false;
    mesh.material.map = null;
    mesh.material.color.setHex(mesh.userData.baseColor);
    mesh.material.metalness = 0.72;
    mesh.material.roughness = 0.18;
    mesh.material.transparent = false;
    mesh.material.opacity = 1;
    mesh.material.depthWrite = true;
    mesh.material.clearcoatRoughness = 0.12;
    mesh.material.needsUpdate = true;
    return;
  }

  // Com mídia: a casca vira vidro colorido e a foto/vídeo aparece na
  // tela esférica interna (efeito bola de cristal / esfera digital).
  pararVideoDaBolinha(mesh);
  mesh.material.map = null;
  mesh.material.color.setHex(mesh.userData.baseColor);
  mesh.material.metalness = 0;
  mesh.material.roughness = 0.06;
  mesh.material.transparent = true;
  mesh.material.opacity = 0.25;
  mesh.material.depthWrite = false;
  mesh.material.clearcoatRoughness = 0.05;
  mesh.material.needsUpdate = true;
  if (fundo) fundo.visible = true;

  const colocarNaTela = (tex) => {
    if (!tela || tela.userData.mediaUrl !== reg.media_url) return; // a bolinha trocou de mídia enquanto carregava
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tela.material.map = tex;
    tela.material.needsUpdate = true;
    tela.visible = true;
  };

  if (reg.media_type === 'image') {
    tela.userData.mediaUrl = reg.media_url;
    textureLoader.load(reg.media_url, (tex) => colocarNaTela(tex));
  } else if (reg.media_type === 'video') {
    tela.userData.mediaUrl = reg.media_url;
    const video = document.createElement('video');
    video.src = reg.media_url;
    video.crossOrigin = 'anonymous';
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.play().catch(() => {});
    mesh.userData.videoEl = video;

    const videoTex = new THREE.VideoTexture(video);
    colocarNaTela(videoTex);
  }
}

// ============================================================================
// 11. INTERAÇÃO POR CLIQUE / TOQUE (RAYCASTING SEM CONFLITO COM ARRASTE)
// ============================================================================
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downPos = { x: 0, y: 0 };

renderer.domElement.addEventListener('pointerdown', (e) => {
  downPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
  if (dist > 6) return; // Usuário estava girando a árvore, não clicando

  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);
  const targets = [...state.bolinhasMeshes, ...state.presentesMeshes];
  const hits = raycaster.intersectObjects(targets, false);

  if (hits.length > 0) {
    const { tipo, id } = hits[0].object.userData;
    if (tipo === 'bolinha') abrirModalBolinha(id);
    if (tipo === 'presente') abrirModalPresente(id, 'tab-escrever');
  }
});

// ============================================================================
// 12. SINCRONIZAÇÃO EM TEMPO REAL COM SUPABASE
// ============================================================================
async function carregarDadosIniciais() {
  const statusEl = document.getElementById('status-sync');

  if (!supabase) {
    statusEl.textContent = '⚠ Configure SUPABASE_URL no script.js';
    statusEl.style.color = '#fcc419';
    return;
  }

  try {
    const [resBolinhas, resPresentes] = await Promise.all([
      supabase.from('bolinhas').select('id, autor, media_url, media_type, ocupada'),
      supabase.from('presentes').select('id, remetente, destinatario, ocupada')
    ]);

    if (resBolinhas.error || resPresentes.error) {
      console.error('Erro ao carregar dados do Supabase:', resBolinhas.error || resPresentes.error);
      statusEl.textContent = '● Erro ao carregar dados — confira o SQL e as chaves';
      statusEl.style.color = '#ff8787';
      return;
    }

    if (resBolinhas.data) {
      resBolinhas.data.forEach((b) => {
        state.bolinhasData.set(b.id, b);
        aplicarMidiaNaBolinha3D(b.id, b);
      });
    }

    if (resPresentes.data) {
      resPresentes.data.forEach((p) => state.presentesData.set(p.id, p));
    }

    atualizarContadores();

    // Realtime: atualiza automaticamente quando outras pessoas decoram a árvore.
    // No evento DELETE o payload.new é null e o id vem em payload.old:
    // sem esse tratamento, um delete quebrava o canal em tempo real.
    supabase
      .channel('arvore-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bolinhas' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const id = payload.old?.id;
          if (id) {
            state.bolinhasData.set(id, { id, ocupada: false });
            aplicarMidiaNaBolinha3D(id, null);
            atualizarContadores();
          }
          return;
        }
        const b = payload.new;
        if (!b) return;
        state.bolinhasData.set(b.id, b);
        aplicarMidiaNaBolinha3D(b.id, b);
        atualizarContadores();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'presentes' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const id = payload.old?.id;
          if (id) {
            state.presentesData.set(id, { id, ocupada: false });
            atualizarContadores();
            preencherSelectCaixas();
          }
          return;
        }
        const p = payload.new;
        if (!p) return;
        state.presentesData.set(p.id, p);
        atualizarContadores();
        preencherSelectCaixas();
      })
      .subscribe();
  } catch (err) {
    statusEl.textContent = '● Modo Offline';
    statusEl.style.color = '#ff8787';
  }
}

function atualizarContadores() {
  let bCount = 0;
  state.bolinhasData.forEach((b) => { if (b.ocupada) bCount++; });
  document.getElementById('count-bolinhas').textContent = bCount;

  let pCount = 0;
  state.presentesData.forEach((p) => { if (p.ocupada) pCount++; });
  document.getElementById('count-presentes').textContent = pCount;
}

// ============================================================================
// 13. LÓGICA DOS MODAIS: BOLINHAS INTERATIVAS
// ============================================================================
const modalBolinha = document.getElementById('modal-bolinha');
const formBolinha = document.getElementById('form-bolinha');
const viewerBolinha = document.getElementById('bolinha-viewer');

function abrirModalBolinha(id) {
  state.selectedBolinhaId = id;
  const reg = state.bolinhasData.get(id);

  document.getElementById('bolinha-numero').textContent = id;
  document.getElementById('preview-upload').classList.add('hidden');
  document.getElementById('bolinha-arquivo').value = '';
  document.getElementById('bolinha-senha').value = '';

  if (reg && reg.ocupada) {
    document.getElementById('bolinha-titulo').textContent = 'Recordação de Natal';
    document.getElementById('bolinha-autor-exibicao').textContent = reg.autor || 'Anônimo';

    const mediaBox = document.getElementById('bolinha-media-container');
    mediaBox.innerHTML = '';
    if (reg.media_type === 'video') {
      const vid = document.createElement('video');
      vid.src = reg.media_url;
      vid.controls = true;
      vid.autoplay = true;
      vid.loop = true;
      mediaBox.appendChild(vid);
    } else {
      const img = document.createElement('img');
      img.src = reg.media_url;
      img.alt = `Foto da bolinha ${id}`;
      mediaBox.appendChild(img);
    }

    viewerBolinha.classList.remove('hidden');
    formBolinha.classList.add('hidden');
  } else {
    document.getElementById('bolinha-titulo').textContent = 'Decorar esta Bolinha';
    document.getElementById('bolinha-autor').value = '';
    document.getElementById('label-bolinha-senha').textContent = 'Crie uma Senha Individual';
    document.getElementById('btn-excluir-bolinha').classList.add('hidden');

    viewerBolinha.classList.add('hidden');
    formBolinha.classList.remove('hidden');
  }

  modalBolinha.classList.remove('hidden');
}

// Alternar para modo edição/exclusão protegida por senha
document.getElementById('btn-abrir-edicao-bolinha').addEventListener('click', () => {
  const reg = state.bolinhasData.get(state.selectedBolinhaId);
  document.getElementById('bolinha-titulo').textContent = 'Editar ou Excluir Bolinha';
  document.getElementById('bolinha-autor').value = reg?.autor || '';
  document.getElementById('label-bolinha-senha').textContent = 'Digite a Senha desta Bolinha';
  document.getElementById('btn-excluir-bolinha').classList.remove('hidden');
  viewerBolinha.classList.add('hidden');
  formBolinha.classList.remove('hidden');
});

// Pré-visualização antes do envio
document.getElementById('bolinha-arquivo').addEventListener('change', (e) => {
  const file = e.target.files[0];
  const preview = document.getElementById('preview-upload');
  if (!file) return preview.classList.add('hidden');

  if (file.size > 15 * 1024 * 1024) {
    mostrarToast('O arquivo ultrapassa o limite de 15MB.');
    e.target.value = '';
    return;
  }

  const url = URL.createObjectURL(file);
  preview.innerHTML = file.type.startsWith('video/')
    ? `<video src="${url}" muted loop autoplay></video>`
    : `<img src="${url}" alt="Pré-visualização" />`;
  preview.classList.remove('hidden');
});

// Salvar Bolinha no Supabase Storage + RPC
formBolinha.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!supabase) return mostrarToast('Configure as chaves do Supabase no script.js.');

  const id = state.selectedBolinhaId;
  const regAtual = state.bolinhasData.get(id);
  const autor = document.getElementById('bolinha-autor').value.trim();
  const senha = document.getElementById('bolinha-senha').value;
  const file = document.getElementById('bolinha-arquivo').files[0];

  if (!regAtual?.ocupada && !file) {
    return mostrarToast('Selecione uma foto ou vídeo para a bolinha.');
  }

  const btn = document.getElementById('btn-salvar-bolinha');
  btn.disabled = true;
  btn.textContent = 'Enviando...';

  try {
    let mediaUrl = regAtual?.media_url || null;
    let mediaType = regAtual?.media_type || null;
    let storagePath = regAtual?.storage_path || null;

    if (file) {
      const ext = file.name.split('.').pop();
      const newPath = `bolinha_${id}_${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from('enfeites')
        .upload(newPath, file, { upsert: true });

      if (upErr) throw upErr;

      const { data: pubData } = supabase.storage.from('enfeites').getPublicUrl(newPath);
      mediaUrl = pubData.publicUrl;
      mediaType = file.type.startsWith('video/') ? 'video' : 'image';
      storagePath = newPath;
    }

    // Validação de senha e gravação segura no servidor via RPC
    const { data, error } = await supabase.rpc('salvar_bolinha', {
      p_id: id,
      p_autor: autor,
      p_media_url: mediaUrl,
      p_media_type: mediaType,
      p_storage_path: storagePath,
      p_senha: senha
    });

    if (error) throw error;
    if (!data?.ok) {
      mostrarToast(data?.erro || 'Senha incorreta!');
      return;
    }

    const atualizado = { id, autor, media_url: mediaUrl, media_type: mediaType, ocupada: true };
    state.bolinhasData.set(id, atualizado);
    aplicarMidiaNaBolinha3D(id, atualizado);
    atualizarContadores();

    mostrarToast(`Bolinha #${id} decorada com sucesso! 🎄`);
    modalBolinha.classList.add('hidden');
  } catch (err) {
    mostrarToast('Erro ao salvar: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar na Árvore';
  }
});

// Excluir Bolinha (exige senha no servidor)
document.getElementById('btn-excluir-bolinha').addEventListener('click', async () => {
  if (!supabase) return;
  const id = state.selectedBolinhaId;
  const senha = document.getElementById('bolinha-senha').value;
  if (!senha) return mostrarToast('Digite a senha da bolinha para excluir.');

  const { data, error } = await supabase.rpc('excluir_bolinha', {
    p_id: id,
    p_senha: senha
  });

  if (error || !data?.ok) {
    return mostrarToast(data?.erro || 'Senha incorreta.');
  }

  if (data?.storage_path) {
    await supabase.storage.from('enfeites').remove([data.storage_path]);
  }

  state.bolinhasData.set(id, { id, ocupada: false });
  aplicarMidiaNaBolinha3D(id, null);
  atualizarContadores();
  mostrarToast(`Conteúdo da bolinha #${id} removido.`);
  modalBolinha.classList.add('hidden');
});

// ============================================================================
// 14. LÓGICA DOS MODAIS: CAIXINHAS DE PRESENTE (AMIGO SECRETO + WHATSAPP)
// ============================================================================
const modalPresente = document.getElementById('modal-presente');

function preencherSelectCaixas() {
  const select = document.getElementById('select-caixa-id');
  select.innerHTML = '';
  for (let i = 1; i <= 12; i++) {
    const p = state.presentesData.get(i);
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = p?.ocupada
      ? `Caixa #${i} — Para: ${p.destinatario}`
      : `Caixa #${i} (Vazia)`;
    select.appendChild(opt);
  }
}

function abrirModalPresente(id, abaInicial = 'tab-escrever') {
  state.selectedPresenteId = id;
  document.getElementById('presente-numero').textContent = id;
  preencherSelectCaixas();
  document.getElementById('select-caixa-id').value = id;

  document.getElementById('carta-revelada').classList.add('hidden');
  document.getElementById('abrir-presente-senha').value = '';
  document.getElementById('btn-whatsapp').classList.add('hidden');

  ativarAbaPresente(abaInicial);
  modalPresente.classList.remove('hidden');
}

function ativarAbaPresente(tabId) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-content').forEach((c) => {
    c.classList.toggle('hidden', c.id !== tabId);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => ativarAbaPresente(btn.dataset.tab));
});

// Botão superior "Ver Amigo Secreto"
document.getElementById('btn-ver-amigo').addEventListener('click', () => {
  abrirModalPresente(1, 'tab-abrir');
});

// Salvar mensagem na caixa de presente
document.getElementById('form-presente').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!supabase) return mostrarToast('Configure as chaves do Supabase no script.js.');

  const id = state.selectedPresenteId;
  const remetente = document.getElementById('presente-remetente').value.trim();
  const destinatario = document.getElementById('presente-destinatario').value.trim();
  const mensagem = document.getElementById('presente-mensagem').value.trim();
  const senha = document.getElementById('presente-senha').value;
  const whatsapp = document.getElementById('presente-whatsapp').value.replace(/\D/g, '');

  const { data, error } = await supabase.rpc('salvar_presente', {
    p_id: id,
    p_remetente: remetente,
    p_destinatario: destinatario,
    p_mensagem: mensagem,
    p_senha: senha
  });

  if (error || !data?.ok) {
    return mostrarToast(data?.erro || 'Erro ao salvar presente.');
  }

  state.presentesData.set(id, { id, remetente, destinatario, ocupada: true });
  atualizarContadores();
  preencherSelectCaixas();

  // Prepara payload para envio oficial via WhatsApp (wa.me)
  state.ultimoWhatsAppPayload = { id, destinatario, senha, whatsapp };
  const btnWa = document.getElementById('btn-whatsapp');
  btnWa.classList.remove('hidden');

  mostrarToast(`Presente guardado na Caixa #${id}! 🎁`);
});

// Compartilhamento oficial via WhatsApp
document.getElementById('btn-whatsapp').addEventListener('click', () => {
  if (!state.ultimoWhatsAppPayload) return;
  const { id, destinatario, senha, whatsapp } = state.ultimoWhatsAppPayload;
  const linkSite = window.location.origin + window.location.pathname;

  const texto =
    `🎄 *Amigo Secreto — Árvore de Natal 3D* 🎁\n\n` +
    `Olá, *${destinatario}*! Deixei um presente especial para você na nossa Árvore de Natal.\n\n` +
    `📦 *Caixa de Presente:* #${id}\n` +
    `🔑 *Sua Senha Secreta:* ${senha}\n\n` +
    `Acesse a árvore, clique em *"Ver Amigo Secreto"* e informe o número da caixa e sua senha:\n${linkSite}`;

  const url = whatsapp
    ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(texto)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`;

  window.open(url, '_blank', 'noopener,noreferrer');
});

// Abrir caixa de presente com senha (validação no servidor)
document.getElementById('form-abrir-presente').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!supabase) return mostrarToast('Configure as chaves do Supabase no script.js.');

  const id = Number(document.getElementById('select-caixa-id').value);
  const senha = document.getElementById('abrir-presente-senha').value;

  const { data, error } = await supabase.rpc('ler_presente', {
    p_id: id,
    p_senha: senha
  });

  if (error || !data?.ok) {
    document.getElementById('carta-revelada').classList.add('hidden');
    return mostrarToast(data?.erro || 'Senha incorreta!');
  }

  document.getElementById('carta-para').textContent = data.destinatario;
  document.getElementById('carta-texto').textContent = data.mensagem;
  document.getElementById('carta-de').textContent = data.remetente;
  document.getElementById('carta-revelada').classList.remove('hidden');
});

// Excluir mensagem da caixa (exige senha no servidor)
document.getElementById('btn-excluir-presente').addEventListener('click', async () => {
  if (!supabase) return;
  const id = Number(document.getElementById('select-caixa-id').value);
  const senha = document.getElementById('abrir-presente-senha').value;
  if (!senha) return mostrarToast('Digite a senha da caixa para apagar.');

  const { data, error } = await supabase.rpc('excluir_presente', {
    p_id: id,
    p_senha: senha
  });

  if (error || !data?.ok) {
    return mostrarToast(data?.erro || 'Senha incorreta.');
  }

  state.presentesData.set(id, { id, ocupada: false });
  atualizarContadores();
  preencherSelectCaixas();
  document.getElementById('carta-revelada').classList.add('hidden');
  mostrarToast(`Caixa #${id} limpa com sucesso.`);
});

// ============================================================================
// 15. CONTROLES DE INTERFACE E RESPONSIVIDADE
// ============================================================================
document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.close).classList.add('hidden');
  });
});

document.getElementById('btn-toggle-rotacao').addEventListener('click', () => {
  state.autoRotate = !state.autoRotate;
  document.getElementById('icon-rotacao').textContent = state.autoRotate ? '⏸' : '▶';
});

document.getElementById('btn-reset-camera').addEventListener('click', () => {
  camera.position.set(0, 5.2, 14.5);
  controls.target.set(0, 4.3, 0);
  controls.update();
});

function mostrarToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.add('hidden'), 3600);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ============================================================================
// 16. LOOP DE ANIMAÇÃO (60 FPS)
// ============================================================================
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const elapsed = clock.getElapsedTime();

  // 1. Rotação automática lenta e contínua (pausada durante interação manual)
  if (state.autoRotate && !state.isUserInteracting) {
    treeGroup.rotation.y += 0.0028;
  }

  // 2. Estrela no topo: oscilação orgânica contínua sem cortes bruscos
  const starPulse =
    0.5 +
    0.35 * Math.sin(elapsed * 1.35) +
    0.15 * Math.sin(elapsed * 2.9 + 1.1);
  starMat.emissiveIntensity = 1.1 + starPulse * 1.9;
  starLight.intensity = 2.6 + starPulse * 3.8;
  starMesh.rotation.y = Math.sin(elapsed * 0.6) * 0.25;

  // 3. Pisca-piscas coloridos em intervalos variados
  for (let i = 0; i < state.piscaLuzes.length; i++) {
    const p = state.piscaLuzes[i];
    const wave = 0.5 + 0.5 * Math.sin(elapsed * p.speed + p.phase);
    const smoothGlow = Math.pow(wave, 2.2);
    p.mesh.material.emissiveIntensity = 0.2 + smoothGlow * 2.4;
    if (p.light) {
      p.light.intensity = smoothGlow * 1.35;
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

// Inicialização
carregarDadosIniciais().finally(() => {
  const loader = document.getElementById('loader');
  loader.classList.add('fade-out');
  animate();
});
