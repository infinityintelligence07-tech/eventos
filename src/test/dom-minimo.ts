// DOM mínimo para renderizar um formulário no Vitest (ambiente node), sem dependência nova.
// O bastante para o React 19 criar a árvore, disparar submit e ler o FormData do segundo envio.

const ouvintes = new Map<object, Record<string, ((evento: Evento) => void)[]>>();

type Evento = {
  type: string;
  target: No | null;
  currentTarget: No | null;
  bubbles: boolean;
  defaultPrevented: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
};

export type No = {
  nodeType: number;
  nodeName: string;
  tagName?: string;
  childNodes: No[];
  children: No[];
  style: Record<string, string>;
  dataset: Record<string, string>;
  ownerDocument: Documento | null;
  parentNode: No | null;
  textContent: string;
  nodeValue: string;
  value: string;
  name: string;
  type: string;
  id: string;
  disabled: boolean;
  checked: boolean;
  className: string;
  namespaceURI: string;
  clientHeight: number;
  clientWidth: number;
  firstChild: No | null;
  setAttribute: (chave: string, valor: string) => void;
  getAttribute: (chave: string) => string | null;
  removeAttribute: (chave: string) => void;
  hasAttribute: (chave: string) => boolean;
  appendChild: (filho: No) => No;
  removeChild: (filho: No) => No;
  insertBefore: (filho: No, referencia: No | null) => No;
  addEventListener: (tipo: string, fn: (evento: Evento) => void) => void;
  removeEventListener: () => void;
  focus: () => void;
  blur: () => void;
  querySelectorAll: (seletor: string) => No[];
  querySelector: (seletor: string) => No | null;
  contains: (outro: No) => boolean;
  getBoundingClientRect: () => { top: number; left: number; right: number; bottom: number; width: number; height: number; x: number; y: number };
  elements?: { namedItem: (nome: string) => No | RadioLista | null };
};

class RadioLista extends Array<No> {
  get value() {
    return this.find((item) => item.checked)?.value ?? "";
  }
}

function no(tag: string): No {
  const filhos: No[] = [];
  const nodo = {
    nodeType: tag === "#text" ? 3 : 1,
    nodeName: tag === "#text" ? "#text" : tag.toUpperCase(),
    tagName: tag === "#text" ? undefined : tag.toUpperCase(),
    childNodes: filhos,
    children: filhos,
    style: {},
    dataset: {},
    ownerDocument: null,
    parentNode: null,
    textContent: "",
    nodeValue: "",
    value: "",
    name: "",
    type: "",
    id: "",
    disabled: false,
    checked: false,
    className: "",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    clientHeight: 0,
    clientWidth: 0,
    firstChild: null as No | null,
    setAttribute(chave: string, valor: string) {
      if (chave === "value") this.value = String(valor);
      else if (chave === "class") this.className = String(valor);
      else (this as Record<string, unknown>)[chave] = String(valor);
    },
    getAttribute(chave: string) {
      if (chave === "value") return this.value;
      const lido = (this as Record<string, unknown>)[chave];
      return typeof lido === "string" ? lido : null;
    },
    removeAttribute() {},
    hasAttribute(chave: string) {
      return this.getAttribute(chave) != null;
    },
    appendChild(filho: No) {
      filho.parentNode = this;
      filhos.push(filho);
      this.firstChild = filhos[0] ?? null;
      return filho;
    },
    removeChild(filho: No) {
      const indice = filhos.indexOf(filho);
      if (indice >= 0) filhos.splice(indice, 1);
      this.firstChild = filhos[0] ?? null;
      return filho;
    },
    insertBefore(filho: No, referencia: No | null) {
      const indice = referencia ? filhos.indexOf(referencia) : -1;
      filhos.splice(indice < 0 ? filhos.length : indice, 0, filho);
      filho.parentNode = this;
      this.firstChild = filhos[0] ?? null;
      return filho;
    },
    addEventListener(tipo: string, fn: (evento: Evento) => void) {
      const bolsa = ouvintes.get(this) ?? {};
      ouvintes.set(this, bolsa);
      (bolsa[tipo] ??= []).push(fn);
    },
    removeEventListener() {},
    focus() {},
    blur() {},
    querySelectorAll(seletor: string) {
      const pedido = seletor.match(/^input\[name="(.+)"\]$/);
      if (!pedido) return [];
      return controles(this).filter((campo) => campo.tagName === "INPUT" && campo.name === pedido[1]);
    },
    querySelector(seletor: string) {
      return this.querySelectorAll(seletor)[0] ?? null;
    },
    contains() {
      return true;
    },
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
    },
  } as No;
  if (tag === "form") {
    nodo.elements = {
      namedItem(nome: string) {
        const achados = controles(nodo).filter((campo) => campo.name === nome);
        if (achados.length === 0) return null;
        if (achados.length === 1) return achados[0]!;
        return RadioLista.from(achados) as unknown as RadioLista;
      },
    };
  }
  return nodo;
}

export type Documento = {
  nodeType: number;
  body: No;
  documentElement: No;
  createElement: (tag: string) => No;
  createElementNS: (ns: string, tag: string) => No;
  createTextNode: (texto: string) => No;
  addEventListener: No["addEventListener"];
  removeEventListener: () => void;
  getElementById: (id: string) => No | null;
  querySelector: (seletor: string) => No | null;
  querySelectorAll: (seletor: string) => No[];
  activeElement: null;
  defaultView: unknown;
};

function controles(raiz: No): No[] {
  const lista: No[] = [];
  const anda = (atual: No) => {
    if (atual.tagName === "INPUT" || atual.tagName === "SELECT" || atual.tagName === "TEXTAREA") lista.push(atual);
    for (const filho of atual.childNodes) anda(filho);
  };
  anda(raiz);
  return lista;
}

export function textoDo(id: string): string {
  const nodo = documento().getElementById(id);
  if (!nodo) return "";
  const pedacos: string[] = [];
  const anda = (atual: No) => {
    if (atual.nodeType === 3) pedacos.push(atual.textContent);
    for (const filho of atual.childNodes) anda(filho);
  };
  anda(nodo);
  return pedacos.length > 0 ? pedacos.join("") : nodo.textContent;
}

let documentoAtual: Documento | null = null;

function documento(): Documento {
  if (!documentoAtual) throw new Error("DOM mínimo ainda não instalado");
  return documentoAtual;
}

export function instalarDomMinimo() {
  if (documentoAtual) return documentoAtual;
  const classes = new Map<string, new () => object>();
  const document = {
    nodeType: 9,
    createElement(tag: string) {
      const criado = no(tag);
      criado.ownerDocument = document as unknown as Documento;
      return criado;
    },
    createElementNS(_ns: string, tag: string) {
      return this.createElement(tag);
    },
    createTextNode(texto: string) {
      const criado = no("#text");
      criado.textContent = String(texto);
      criado.nodeValue = String(texto);
      return criado;
    },
    addEventListener(tipo: string, fn: (evento: Evento) => void) {
      const bolsa = ouvintes.get(document) ?? {};
      ouvintes.set(document, bolsa);
      (bolsa[tipo] ??= []).push(fn);
    },
    removeEventListener() {},
    getElementById(id: string) {
      const anda = (atual: No): No | null => {
        if (atual.id === id) return atual;
        for (const filho of atual.childNodes) {
          const achado = anda(filho);
          if (achado) return achado;
        }
        return null;
      };
      return anda(document.body);
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    activeElement: null,
    body: null as unknown as No,
    documentElement: null as unknown as No,
    defaultView: null as unknown,
  };
  document.body = document.createElement("body");
  document.documentElement = document.createElement("html");
  document.documentElement.clientHeight = 800;
  document.documentElement.clientWidth = 1280;
  const janela = new Proxy(
    {
      document,
      event: undefined,
      innerWidth: 1280,
      innerHeight: 800,
      visualViewport: null,
      location: { href: "http://localhost/" },
      navigator: { userAgent: "node" },
      getComputedStyle: () => ({ getPropertyValue: () => "" }),
      requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0),
      cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
      addEventListener() {},
      removeEventListener() {},
      HTMLElement: class HTMLElement {},
      HTMLInputElement: class HTMLInputElement {},
      Element: class Element {},
      Node: class Node {},
      RadioNodeList: RadioLista,
    },
    {
      get(alvo, prop, receptor) {
        if (Reflect.has(alvo, prop)) return Reflect.get(alvo, prop, receptor);
        if (typeof prop === "string" && prop.startsWith("HTML")) {
          if (!classes.has(prop)) classes.set(prop, class {});
          return classes.get(prop);
        }
        return undefined;
      },
    },
  );
  document.defaultView = janela;
  const globo = globalThis as Record<string, unknown>;
  globo.window = janela;
  globo.document = document;
  globo.HTMLElement = janela.HTMLElement;
  globo.Element = janela.Element;
  globo.Node = janela.Node;
  globo.HTMLInputElement = janela.HTMLInputElement;
  globo.RadioNodeList = RadioLista;
  globo.IS_REACT_ACT_ENVIRONMENT = true;
  globo.FormData = class FormDataDoFormulario {
    private pares: [string, string][];
    constructor(form?: No) {
      this.pares = [];
      if (!form) return;
      for (const campo of controles(form)) {
        if (campo.disabled || !campo.name) continue;
        if ((campo.type === "radio" || campo.type === "checkbox") && !campo.checked) continue;
        this.pares.push([campo.name, campo.value]);
      }
    }
    get(nome: string) {
      return this.pares.find(([chave]) => chave === nome)?.[1] ?? null;
    }
    entries() {
      return this.pares.values();
    }
  };
  documentoAtual = document;
  return document;
}

export async function dispararSubmit(form: No) {
  const { act } = await import("react");
  const bolsa = ouvintes.get(documento().body) ?? {};
  const evento: Evento = {
    type: "submit",
    target: form,
    currentTarget: documento().body,
    bubbles: true,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {},
  };
  await act(async () => {
    for (const ouvinte of bolsa.submit ?? []) ouvinte(evento);
  });
}

export function formularioNaTela(): No {
  const achado = documento().body.childNodes.find((filho) => filho.tagName === "FORM") ?? procuraForm(documento().body);
  if (!achado) throw new Error("formulário não renderizado");
  return achado;
}

function procuraForm(raiz: No): No | null {
  if (raiz.tagName === "FORM") return raiz;
  for (const filho of raiz.childNodes) {
    const achado = procuraForm(filho);
    if (achado) return achado;
  }
  return null;
}
