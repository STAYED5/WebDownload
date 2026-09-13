const mostrarResultado = document.getElementById("resultado");
const contentAudios = document.getElementById("contentAudios");
const contentVideos = document.getElementById("contentVideos");
const inicio = document.getElementById("inicio");
const input = document.getElementById("url");
const pantallaProgreso = document.getElementById("pantalla-progreso");
const progresoTitulo = document.getElementById("progreso-titulo");
const progresoDuracion = document.getElementById("progreso-duracion");
const progressFill = document.getElementById("progress-fill");
const progressText = document.getElementById("progress-text");
const estatusProgress = document.getElementById("estatusdescarga");
const booxSpinner = document.getElementById("spinner");
const spinnerRing = document.getElementById("spinner-ring");
const tableContainer = document.getElementById("tableContainer");
const lastTitle = document.getElementById("lastTitle");
const todayCount = document.getElementById("todayCount");
const queueCount = document.getElementById("queueCount");
const queueStatus = document.getElementById("queueStatus");
const fecha = new Date().toLocaleString("es-VE", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

//WebSocket
const socket = io();
socket.on("connect", () => {
  console.log(socket.id);
});

socket.on("progreso", (datos) => {
  console.log(datos);

  progressFill.style.width = datos.porcentaje + "%";
  progressText.textContent = datos.porcentaje + "%";
  estatusProgress.textContent = datos.estado;
  if (datos.porcentaje >= 100) {
    spinnerRing.style.display = "none";
    booxSpinner.classList.add("end");
    estatusProgress.textContent = datos.estado;
  }
});

socket.on("usuarios", (cantidad) => {
  if (!queueRunning) {
    queueStatus.textContent = `${cantidad} usuario${cantidad === 1 ? "" : "s"} conectado${cantidad === 1 ? "" : "s"}`;
  }
});

socket.on("ultima-descarga", (data) => {
  lastTitle.textContent = data.titulo;
});

/*Ajustes del Input*/
input.focus({ preventScroll: true });
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    input.blur();
    buscar();
  }
});

input.addEventListener("focus", detectarClipboard, { once: true });

async function detectarClipboard() {
  try {
    const texto = await navigator.clipboard.readText();
    if (texto) {
      document.getElementById("cargarUrl").classList.add("active");
    }
  } catch (err) {
    console.error(err);
  }
}

async function cargarEnlace() {
  const texto = await navigator.clipboard.readText();
  input.value = texto;
  closeModal("cargarUrl");
}

let playlistQueue = [];
let queueRunning = false;
let queueStopRequested = false;
let cancelRequested = false;
let currentPlaylistTitle = "Playlist";

let tituloVideo = "";
let idVideo = "";
let playlistMode = "audio";

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem("historialDescargas") || "[]");
  } catch (error) {
    return [];
  }
}

function saveToHistory(titulo, formato) {
  const historial = getHistory().filter((item) => item.titulo !== titulo);
  historial.unshift({
    titulo,
    formato,
    fecha: new Date().toLocaleDateString("es-VE", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
  });
  localStorage.setItem("historialDescargas", JSON.stringify(historial.slice(0, 12)));
  const hoy = new Date().toLocaleDateString("es-VE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  todayCount.textContent = `${historial.filter((item) => item.fecha === hoy).length} canciones`;
  renderHistory();
}

function renderHistory() {
  const historial = getHistory();
  const panel = document.getElementById("history-panel");
  const lista = document.getElementById("history-list");

  if (!historial.length) {
    panel.hidden = true;
    panel.classList.remove("is-visible");
    return;
  }

  panel.hidden = false;
  lista.innerHTML = historial
    .map(
      (item) => `
        <div class="history-item">
          <strong title="${item.titulo}">${item.titulo}</strong>
          <span>${item.formato} · ${item.fecha}</span>
        </div>
      `,
    )
    .join("");
}

function toggleHistory() {
  const panel = document.getElementById("history-panel");
  if (panel.hidden) {
    panel.hidden = false;
  }
  const visible = panel.classList.toggle("is-visible");
  document.querySelector(".history-toggle").setAttribute("aria-expanded", visible);
}

function clearHistory() {
  localStorage.removeItem("historialDescargas");
  renderHistory();
}

function openPlaylistModal() {
  document.getElementById("playlist-modal").classList.add("active");
  setTimeout(() => document.getElementById("playlist-input").focus(), 100);
}

function selectPlaylistMode(mode) {
  playlistMode = mode;
  document.querySelectorAll(".mode-option").forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });
}

async function downloadPlaylist() {
  const playlistUrl = document.getElementById("playlist-input").value.trim();
  const status = document.getElementById("playlist-status");
  const button = document.querySelector(".playlist-submit");

  if (!playlistUrl) {
    status.textContent = "Pega primero el enlace de la playlist.";
    return;
  }

  button.disabled = true;
  status.textContent = "Leyendo canciones...";

  try {
    const respuesta = await fetch("/playlist/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: playlistUrl }),
    });

    if (!respuesta.ok) {
      const error = await respuesta.json();
      throw new Error(error.mensaje || "No se pudo leer la playlist.");
    }

    const datos = await respuesta.json();
    if (!datos.canciones.length) {
      throw new Error("No se encontraron canciones en la playlist.");
    }

    playlistQueue = datos.canciones.map((cancion) => ({
      ...cancion,
      estado: "pending",
    }));
    closeModal("playlist-modal");
    currentPlaylistTitle = datos.titulo;
    renderQueue(currentPlaylistTitle);
    processQueue();
  } catch (error) {
    status.textContent = error.message || "No se pudo preparar la playlist.";
  } finally {
    button.disabled = false;
  }
}

function renderQueue(titulo = currentPlaylistTitle) {
  const panel = document.getElementById("queue-panel");
  const lista = document.getElementById("queue-list");
  panel.hidden = false;
  queueCount.textContent = `${playlistQueue.filter((item) => item.estado === "pending").length} pendientes`;
  document.getElementById("queue-progress-label").textContent =
    `${playlistQueue.filter((item) => item.estado === "done").length} / ${playlistQueue.length}`;
  lista.innerHTML = `
    <div class="queue-title"><i class="fa-solid fa-layer-group"></i> ${titulo}</div>
    ${playlistQueue.map((item, index) => `
      <div class="queue-item ${item.estado}" data-queue-index="${index}">
        <span class="queue-index">${String(item.posicion).padStart(2, "0")}</span>
        <strong title="${item.titulo}">${item.titulo}</strong>
        <span class="queue-state">${queueLabel(item.estado)}</span>
      </div>
    `).join("")}
  `;
}

function queueLabel(estado) {
  return { pending: "En espera", active: "Descargando", done: "Completada", error: "Error" }[estado];
}

async function processQueue() {
  if (queueRunning) return;
  queueRunning = true;
  queueStopRequested = false;
  for (const [index, cancion] of playlistQueue.entries()) {
    if (queueStopRequested) break;
    if (cancion.estado === "done") continue;
    cancion.estado = "active";
    renderQueue();
    try {
      await downloadQueueItem(cancion);
      cancion.estado = "done";
      saveToHistory(cancion.titulo, playlistMode === "audio" ? "MP3" : "MP4");
    } catch (error) {
      cancion.estado = "error";
    }
    renderQueue();
  }
  queueRunning = false;
  queueStatus.textContent = queueStopRequested ? "Cola detenida" : "Cola completada";
  queueCount.textContent = `${playlistQueue.filter((item) => item.estado === "pending").length} pendientes`;
}

async function downloadQueueItem(cancion) {
  const endpoint = playlistMode === "audio" ? "/download/audio" : "/download/video";
  const body = playlistMode === "audio"
    ? { url: cancion.url, titulo: cancion.titulo, socketId: socket.id }
    : { url: cancion.url, titulo: cancion.titulo, formato: "bestvideo", tieneAudio: false, socketId: socket.id };
  const respuesta = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!respuesta.ok) {
    const error = await respuesta.json();
    throw new Error(error.mensaje || "No se pudo descargar la canción.");
  }
  const blob = await respuesta.blob();
  const enlace = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = enlace;
  anchor.download = `${cancion.titulo}.${playlistMode === "audio" ? "mp3" : "mp4"}`;
  anchor.click();
  URL.revokeObjectURL(enlace);
}

async function detenerDescarga() {
  cancelRequested = true;
  queueStopRequested = true;
  await fetch("/download/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ socketId: socket.id }),
  }).catch(() => {});
  if (queueRunning) {
    queueStatus.textContent = "Deteniendo cola...";
  } else {
    estatusProgress.textContent = "Descarga detenida";
    pantallaProgreso.style.display = "none";
  }
}

//Modal Funcion
function openAccessModal() {
  document.getElementById("access-modal").classList.add("active");
  setTimeout(() => document.getElementById("access-input").focus(), 100);
}

function quickAccess(id) {
  openAccessModal();
  document.getElementById("access-input").value = id;
  checkAccess();
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.remove("active");
  if (modalId === "access-modal") {
    document.getElementById("access-response").innerHTML = "";
    document.getElementById("access-input").value = "";
  }
  if (modalId === "delete-modal") {
    memberToDeleteId = null;
  }
}

//Funciones del sistema
function back() {
  mostrarResultado.style.display = "none";
  pantallaProgreso.style.display = "none";
  document.getElementById("url").value = "";
  if (tableContainer.classList.contains("active")) {
    tableContainer.classList.remove("active");
    void tableContainer.offsetWidth;
    tableContainer.classList.add("end");
  }
}

async function buscar() {
  const url = document.getElementById("url").value;
  if (!url.trim()) {
    input.focus();
    return;
  }

  document.getElementById("spinnerLoad").style.display = "";

  try {
    const respuesta = await fetch("/info", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url }),
    });

    const datos = await respuesta.json();
    if (!respuesta.ok) {
      throw new Error(datos.error || datos.mensaje || "No se pudo obtener la información.");
    }

  const minutos = Math.floor(datos.duracion / 60);
  const segundos = (datos.duracion % 60).toString().padStart(2, "0");
  tituloVideo = datos.titulo;

  console.log(idVideo);
  if (datos) {
    tableContainer.classList.remove("end");
    void tableContainer.offsetWidth;
    tableContainer.classList.add("active");
    document.getElementById("spinnerLoad").classList.remove("end");
    document.getElementById("spinnerLoad").classList.add("active");
    setTimeout(() => {
      document.getElementById("resultado").style.display = "";
      document.getElementById("spinnerLoad").style.display = "none";
    }, 500);
  }

  document.getElementById("titulo").textContent = datos.titulo;
  document.getElementById("miniatura").src = datos.thumbnail;
  document.getElementById("channel").textContent = datos.canal;
  document.getElementById("titulo2").textContent = datos.titulo;
  document.getElementById("miniatura2").src = datos.thumbnail;
  document.getElementById("channel2").textContent = datos.canal;
  document.getElementById("año").textContent = `año ` + datos.año;
  document.getElementById("duration").textContent =
    `Duracion: ${minutos}:${segundos}`;

  const mejorAudio = datos.formatos
    .filter((f) => f.acodec !== "none")
    .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0];

  const videos = [];
  const audios = [
    {
      calidad: "Maxima Calidad",
      acodec:"MP3",
      tamaño: mejorAudio.filesize
        ? `${(mejorAudio.filesize / 1024 / 1024).toFixed(2)} MB`
        : "Desconocido",
    },
  ];

  for (const formato of datos.formatos) {
    const formatoBonito = {
      id: formato.format_id,

      calidad: formato.format_note,

      resolucion: formato.resolution,

      extension: formato.ext,

      vcodec: formato.vcodec,

      tieneVideo: formato.vcodec !== "none",

      tieneAudio: formato.acodec !== "none",

      fps: formato.fps,

      tamaño: formato.filesize
        ? `${(formato.filesize / 1024 / 1024).toFixed(2)} MB`
        : "Desconocido",
    };

    if (formatoBonito.tieneVideo) {
      videos.push(formatoBonito);
    }
  }
  const l1 = document.getElementById("l1");
  const l2 = document.getElementById("l2");

  function render(lista, accion) {

    let html = "";
    lista.forEach((formato) => {
      html += `
            <button class="bto"
                onclick="${accion}('${formato.id}', ${formato.tieneAudio})">
                <div>
                    <h1>${formato.calidad}</h1>
                </div>
                 <div>
                      <p>${
                        formato.tieneVideo
                          ? `${formato.vcodec} • ${formato.fps} FPS`
                          :formato.acodec
                      }</p>
                    </div>
                <div>
                    <p>${formato.tamaño}</p>
                </div>

            </button>
        `;
    });
    return html;
  }

  l1.innerHTML = render(audios, "descargarAudio");
  l2.innerHTML = render(videos, "descargarVideo");
  } catch (error) {
    document.getElementById("spinnerLoad").style.display = "none";
    alert(error.message || "No se pudo consultar el enlace.");
  }
}

async function descargarVideo(formato, tieneAudio) {
  const url = document.getElementById("url").value;
  cancelRequested = false;
  mostrarResultado.style.display = "none";
  pantallaProgreso.style.display = "";

  const respuesta = await fetch("/download/video", {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      url,
      formato,
      tieneAudio,
      titulo: tituloVideo,
      socketId: socket.id,
    }),
  });

  if (!respuesta.ok) {
    const error = await respuesta.json();

    if (cancelRequested) return;
    alert(error.mensaje);

    return;
  }

  const blob = await respuesta.blob();
  localStorage.setItem("ultimaDescarga", tituloVideo);
  saveToHistory(tituloVideo, "MP4");
  const enlace = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = enlace;
  a.download = tituloVideo + ".mp4";
  a.click();

  document.getElementById("url").value = "";

  setTimeout(() => {
    pantallaProgreso.style.display = "none";
    tableContainer.classList.remove("active");
    tableContainer.classList.add("end");
  }, 3000);
}

async function descargarAudio() {
  const url = document.getElementById("url").value;
  cancelRequested = false;

  mostrarResultado.style.display = "none";
  pantallaProgreso.style.display = "";

  const respuesta = await fetch("/download/audio", {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      url,
      titulo: tituloVideo,
      socketId: socket.id,
    }),
  });

  if (!respuesta.ok) {
    const error = await respuesta.json();

    if (cancelRequested) return;
    alert(error.mensaje);

    return;
  }

  const blob = await respuesta.blob();
  localStorage.setItem("ultimaDescarga", tituloVideo);
  saveToHistory(tituloVideo, "MP3");
  const enlace = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = enlace;
  a.download = tituloVideo + ".mp3";
  a.click();

  URL.revokeObjectURL(enlace);
  document.getElementById("url").value = "";
  setTimeout(() => {
    pantallaProgreso.style.display = "none";
    tableContainer.classList.remove("active");
    tableContainer.classList.add("end");
  }, 3000);
}

const ultimaDescarga = localStorage.getItem("ultimaDescarga");

lastTitle.textContent = ultimaDescarga || "Ninguna descarga";
todayCount.textContent = `${getHistory().filter((item) => item.fecha === new Date().toLocaleDateString("es-VE", { day: "2-digit", month: "short", year: "numeric" })).length} canciones`;
renderHistory();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => {
        console.log("Service Worker registrado");
      })
      .catch((err) => {
        console.error(err);
      });
  });
}
