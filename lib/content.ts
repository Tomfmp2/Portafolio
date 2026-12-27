/** All the copy of the site, in both languages. Facts only: everything here can be checked. */

export const links = {
  email: "tom.pradamd@gmail.com",
  cv: "/CV/Tomas_Medina_CV.pdf",
  github: "https://github.com/Tomfmp2",
  linkedin: "https://www.linkedin.com/in/tomasmedinadev/",
  telegram: "https://t.me/TomasMedinaDev",
  ocap: "https://github.com/Tomfmp2/OCAP-Open-Conversational-Automation-Platform",
  feria: "https://festivalmagico.vercel.app",
  autotaller: "https://github.com/Tomfmp2/AutoTallerManager-",
  tiquetes: "https://github.com/Tomfmp2/Sistema-de-Gesti-n-de-Tiquetes-A-reos",
  betplay: "https://github.com/Tomfmp2/ligaBetplay_C-",
  banking: "https://github.com/Tomfmp2/banking-system-Python",
  techdistrib: "https://github.com/Tomfmp2/MySQL-2-final-project",
};

const es = {
  shell: {
    skip: "Saltar al contenido",
    home: "Tomás Medina, volver al inicio",
    nav: "Apartados",
    index: "Índice",
    close: "Cerrar el índice",
    language: "English",
    languageLabel: "Read this site in English",
    worlds: {
      aire: "Inicio",
      feria: "Feria Mágica",
      ocap: "OCAP",
      vuelo: "Elige una silla",
      consola: "Programas",
      tablero: "Trayectoria",
      postal: "Escríbeme",
    },
  },
  air: {
    name: [["Tom", "ás"], ["Med", "ina"]],
    about: "Desarrollador full-stack en Bucaramanga, Colombia. Hago la interfaz, la API, la base de datos y el despliegue.",
    label: "Infla otra palabra",
    placeholder: "tu nombre",
    submit: "Inflar",
    reset: "Volver a mi nombre",
    loose: "Soltar las letras",
    tidy: "Volver a ordenarlas",
    report: "{letters} letras calculadas en tu equipo en {ms} ms a partir de la tipografía, sin modelos descargados.",
    hint: "Arrástralas o mantén una pulsada.",
    greeting: "Hola, {name}",
  },
};

type Content = typeof es;

const en: Content = {
  shell: {
    skip: "Skip to content",
    home: "Tomás Medina, back to the start",
    nav: "Sections",
    index: "Index",
    close: "Close the index",
    language: "Español",
    languageLabel: "Leer este sitio en español",
    worlds: {
      aire: "Home",
      feria: "Feria Mágica",
      ocap: "OCAP",
      vuelo: "Pick a seat",
      consola: "Programs",
      tablero: "Path so far",
      postal: "Write to me",
    },
  },
  air: {
    name: [["Tom", "ás"], ["Med", "ina"]],
    about: "Full-stack developer in Bucaramanga, Colombia. I build the interface, the API, the database and the deployment.",
    label: "Inflate another word",
    placeholder: "your name",
    submit: "Inflate",
    reset: "Back to my name",
    loose: "Let the letters go",
    tidy: "Put them back",
    report: "{letters} letters computed on your device in {ms} ms from the typeface alone, with no downloaded models.",
    hint: "Drag them, or press and hold one.",
    greeting: "Hello, {name}",
  },
};

export type { Content };
export const content: Record<"es" | "en", Content> = { es, en };
