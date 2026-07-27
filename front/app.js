const mostrarResultado = document.getElementById("resultado");
const mostrarLoader = document.getElementById("loader");
const contentAudios = document.getElementById("contentAudios");
const contentVideos = document.getElementById("contentVideos");
const inicio = document.getElementById("inicio");
const input = document.getElementById("url");
const pantallaProgreso = document.getElementById("pantalla-progreso");
const progresoTitulo = document.getElementById("progreso-titulo");
const progresoDuracion = document.getElementById("progreso-duracion");
const progressFill = document.getElementById("progress-fill");
const progressText = document.getElementById("progress-text");
const progressOut = document.getElementById("estatusdescarga");
const spinnerRing = document.getElementById("spinner-ring");

/*WebSocket*/
const socket = io();

socket.on("connect", () => {
  console.log(socket.id);
});

socket.on("progreso", (porcentaje) => {
  console.log(porcentaje);

  progressFill.style.width = porcentaje + "%";

  progressText.textContent = porcentaje + "%";

  if (porcentaje >= 100) {
    spinnerRing.style.display = "none";
    progressOut.textContent = "¡Descarga completada!";
  }
});

/*Ajustes del Input*/
input.focus();
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    buscar();
  }
});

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

/* */
let tituloVideo = "";
let idVideo = "";

async function buscar() {
  mostrarResultado.style.display = "none";
  mostrarLoader.style.display = "";

  const url = document.getElementById("url").value;

  const respuesta = await fetch("/info", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      url: url,
    }),
  });

  const datos = await respuesta.json();
  const minutos = Math.floor(datos.duracion / 60);
  const segundos = (datos.duracion % 60).toString().padStart(2, "0");
  tituloVideo = datos.titulo;
  console.log(idVideo);

  document.getElementById("titulo").textContent = datos.titulo;
  document.getElementById("miniatura").src = datos.thumbnail;
  document.getElementById("channel").textContent = datos.canal;
  document.getElementById("titulo2").textContent = datos.titulo;
  document.getElementById("miniatura2").src = datos.thumbnail;
  document.getElementById("channel2").textContent = datos.canal;
  document.getElementById("año").textContent = `año ` + datos.año;
  document.getElementById("duration").textContent =
    `Duracion: ${minutos}:${segundos}`;

  loader.style.display = "none";
  document.getElementById("resultado").style.display = "";

  const mejorAudio = datos.formatos
    .filter((f) => f.acodec !== "none")
    .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0];

  const videos = [];
  const audios = [
    {
      calidad: "Maxima Calidad",
      acodec: "MP3",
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
                          : formato.acodec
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
}

async function descargarVideo(formato, tieneAudio) {
  const url = document.getElementById("url").value;
  mostrarResultado.style.display = "none";
  pantallaProgreso.style.display = "";
  if (pantallaProgreso.style.display === "") {
    progressText.textContent = "0%";
    progressFill.style.width = "0%";
  }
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

    alert(error.mensaje);

    return;
  }

  const blob = await respuesta.blob();
  const enlace = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = enlace;
  a.download = tituloVideo + ".mp4";
  a.click();

  document.getElementById("url").value = "";

  setTimeout(() => {
    pantallaProgreso.style.display = "none";
  }, 3000);
}

async function descargarAudio() {
  const url = document.getElementById("url").value;

  mostrarResultado.style.display = "none";
  pantallaProgreso.style.display = "";
  if (pantallaProgreso.style.display === "") {
    progressText.textContent = "0%";
    progressFill.style.width = "0%";
  }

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

    alert(error.mensaje);

    return;
  }

  const blob = await respuesta.blob();
  const enlace = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = enlace;
  a.download = tituloVideo + ".mp3";
  a.click();

  URL.revokeObjectURL(enlace);
  document.getElementById("url").value = "";
  setTimeout(() => {
    pantallaProgreso.style.display = "none";
  }, 3000);
}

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
