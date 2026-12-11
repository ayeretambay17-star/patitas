const loginScreen = document.getElementById("loginScreen");
const appShell = document.getElementById("appShell");
const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const emptyData = () => ({
  clientes: [],
  mascotas: [],
  productos: [],
  ventas: [],
  compras: [],
  internaciones: [],
  vacunas: [],
  deudas: []
});

let data = emptyData();
let supabaseClient = null;
let currentUserId = null;
let activatingUserId = null;
let rememberSession = false;
let editing = null;
let currentType = null;
let toastTimer = null;

const authStorageKey = "patitas-supabase-auth";
rememberSession = Boolean(localStorage.getItem(authStorageKey));

const authStorage = {
  getItem(key) {
    const persistentValue = localStorage.getItem(key);
    return persistentValue || sessionStorage.getItem(key);
  },
  setItem(key, value) {
    const preferredStorage = rememberSession ? localStorage : sessionStorage;
    const otherStorage = rememberSession ? sessionStorage : localStorage;
    otherStorage.removeItem(key);
    preferredStorage.setItem(key, value);
  },
  removeItem(key) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
};

function isSupabaseConfigured() {
  const config = window.PATITAS_SUPABASE_CONFIG;
  return Boolean(
    window.supabase &&
    config &&
    /^https:\/\/.+\.supabase\.co\/?$/.test(config.url) &&
    config.anonKey &&
    !config.anonKey.includes("TU_CLAVE")
  );
}

if (isSupabaseConfigured()) {
  supabaseClient = window.supabase.createClient(
    window.PATITAS_SUPABASE_CONFIG.url,
    window.PATITAS_SUPABASE_CONFIG.anonKey,
    {
      auth: {
        storage: authStorage,
        storageKey: authStorageKey,
        persistSession: true,
        autoRefreshToken: true
      }
    }
  );
} else {
  loginError.textContent = window.supabase
    ? "Configurá la URL y la clave pública de Supabase en supabase-config.js."
    : "No se pudo cargar la librería de Supabase.";
}

function showPatitasApp(email) {
  loginScreen.classList.add("login-hidden");
  appShell.classList.remove("login-hidden");
  document.getElementById("signedInEmail").textContent = email || "";
}

function showPatitasLogin() {
  appShell.classList.add("login-hidden");
  loginScreen.classList.remove("login-hidden");
}

function friendlyError(error) {
  const message = error && error.message ? error.message : "Error inesperado.";
  if (message.includes("clientes_dni_key")) return "Ya existe un cliente con ese DNI.";
  if (message.includes("productos_codigo_key")) return "Ya existe un producto con ese código.";
  if (message.includes("mascotas_cliente_id_fkey") || message.includes("ventas_cliente_id_fkey")) {
    return "No se puede eliminar el cliente porque tiene mascotas o ventas asociadas.";
  }
  if (message.includes("ventas_producto_id_fkey")) {
    return "No se puede eliminar el producto porque aparece en ventas registradas.";
  }
  return message;
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 4000);
}

function reportError(action, error) {
  console.error(action, error);
  showToast(`${action}: ${friendlyError(error)}`);
}

function money(value) {
  return "$ " + Number(value || 0).toLocaleString("es-AR");
}

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

async function loadData() {
  const results = await Promise.all([
    supabaseClient.from("clientes").select("*").order("nombre"),
    supabaseClient.from("mascotas").select("*").order("nombre"),
    supabaseClient.from("productos").select("*").order("nombre"),
    supabaseClient.from("ventas").select("*").order("fecha", { ascending: false }),
    supabaseClient.from("compras").select("*").order("fecha", { ascending: false }),
    supabaseClient.from("internaciones").select("*").order("fecha_ingreso", { ascending: false }),
    supabaseClient.from("vacunas").select("*").order("fecha", { ascending: false }),
    supabaseClient.from("deudas").select("*").order("id", { ascending: false })
  ]);

  const failedResult = results.find(result => result.error);
  if (failedResult) throw failedResult.error;

  const [
    clientesResult,
    mascotasResult,
    productosResult,
    ventasResult,
    comprasResult,
    internacionesResult,
    vacunasResult,
    deudasResult
  ] = results;

  const clientes = clientesResult.data;
  const productos = productosResult.data;

  const clientsById = new Map(clientes.map(client => [client.id, client]));
  const productsById = new Map(productos.map(product => [product.id, product]));
  const petsById = new Map(mascotasResult.data.map(pet => [pet.id, pet]));

  data = {
    clientes,
    mascotas: mascotasResult.data.map(pet => ({
      ...pet,
      dueno: clientsById.get(pet.cliente_id)?.nombre || ""
    })),
    productos,
    ventas: ventasResult.data.map(sale => ({
      ...sale,
      cliente: clientsById.get(sale.cliente_id)?.nombre || "",
      producto: productsById.get(sale.producto_id)?.nombre || ""
    })),
    compras: comprasResult.data.map(buy => ({
      ...buy,
      producto: productsById.get(buy.producto_id)?.nombre || "—"
    })),
    internaciones: internacionesResult.data.map(stay => ({
      ...stay,
      mascota: petsById.get(stay.mascota_id)?.nombre || ""
    })),
    vacunas: vacunasResult.data.map(vac => ({
      ...vac,
      mascota: petsById.get(vac.mascota_id)?.nombre || ""
    })),
    deudas: deudasResult.data.map(debt => ({
      ...debt,
      cliente: clientsById.get(debt.cliente_id)?.nombre || "",
      paciente: petsById.get(debt.mascota_id)?.nombre || "—"
    }))
  };

  renderAll();
}

async function activateSession(session) {
  if (!session || !session.user) return;

  const userId = session.user.id;
  if (currentUserId === userId || activatingUserId === userId) return;

  activatingUserId = userId;

  try {
    await loadData();
    currentUserId = userId;
    showPatitasApp(session.user.email);
    loginError.textContent = "";
  } catch (error) {
    console.error("No se pudieron cargar los datos de Supabase.", error);
    loginError.textContent = `No se pudieron cargar los datos: ${friendlyError(error)}`;
    showPatitasLogin();
  } finally {
    activatingUserId = null;
  }
}

function clearSessionView() {
  currentUserId = null;
  activatingUserId = null;
  data = emptyData();
  renderAll();
  showPatitasLogin();
}

if (supabaseClient) {
  supabaseClient.auth.onAuthStateChange((event, session) => {
    window.setTimeout(() => {
      if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
        activateSession(session);
      } else if (event === "SIGNED_OUT") {
        clearSessionView();
      }
    }, 0);
  });

  supabaseClient.auth.getSession().then(({ data: sessionData, error }) => {
    if (error) throw error;

    if (sessionData.session) {
      activateSession(sessionData.session);
    } else {
      showPatitasLogin();
    }
  }).catch(error => {
    console.error("No se pudo restaurar la sesión.", error);
    loginError.textContent = `No se pudo comprobar la sesión: ${friendlyError(error)}`;
    showPatitasLogin();
  });
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  if (!supabaseClient) {
    loginError.textContent = "Configurá Supabase antes de iniciar sesión.";
    return;
  }

  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value;
  rememberSession = document.getElementById("rememberLogin").checked;

  try {
    const { data: sessionData, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await activateSession(sessionData.session);
  } catch (error) {
    console.error("No se pudo iniciar sesión.", error);
    loginError.textContent = `No se pudo iniciar sesión: ${friendlyError(error)}`;
  }
});

document.getElementById("togglePassword").addEventListener("click", () => {
  const field = document.getElementById("loginPassword");
  field.type = field.type === "password" ? "text" : "password";
});

document.getElementById("logoutButton").addEventListener("click", async () => {
  if (!supabaseClient) return;

  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
    loginForm.reset();
    clearSessionView();
  } catch (error) {
    reportError("No se pudo cerrar la sesión", error);
  }
});

function go(page) {
  const target = document.getElementById("page-" + page);
  if (!target) return;

  document.querySelectorAll(".page").forEach(section => section.classList.remove("active"));
  target.classList.add("active");

  document.querySelectorAll(".nav-link").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  const activeButton = document.querySelector(`.nav-link[data-page="${page}"]`);
  document.getElementById("currentSection").textContent = activeButton
    ? activeButton.textContent.replace(/^[^a-zA-ZáéíóúÁÉÍÓÚñÑ]+/, "").trim()
    : page[0].toUpperCase() + page.slice(1);
  document.getElementById("sidebar").classList.remove("open");
}

document.querySelectorAll(".nav-link[data-page]").forEach(button => {
  button.addEventListener("click", () => go(button.dataset.page));
});

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => go(button.dataset.go));
});

document.getElementById("menuToggle").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("open");
});

document.getElementById("todayDate").textContent = new Date().toLocaleDateString("es-AR", {
  day: "2-digit",
  month: "long",
  year: "numeric"
});

const configs = {
  clientes: {
    title: "cliente",
    fields: [
      ["nombre", "Nombre y apellido", "text", true],
      ["dni", "DNI", "text", true],
      ["telefono", "Teléfono", "tel", true],
      ["email", "Email", "email", false],
      ["direccion", "Dirección", "text", false]
    ]
  },

  mascotas: {
    title: "mascota",
    fields: [
      ["nombre", "Nombre de la mascota", "text", true],
      ["especie", "Especie", "select", true, ["Perro", "Gato", "Ave", "Conejo", "Otro"]],
      ["raza", "Raza", "text", false],
      ["sexo", "Sexo", "select", true, ["Hembra", "Macho"]],
      ["edad", "Edad", "text", false],
      ["chip", "Chip", "text", false],
      ["castrado", "Castrado", "select", false, ["No", "Sí"]],
      ["reproductor", "Reproductor", "select", false, ["No", "Sí"]],
      ["adoptado", "Adoptado", "select", false, ["No", "Sí"]],
      ["comentario", "Comentario", "text", false],
      ["cliente_id", "Dueño", "select", true, "clientes"]
    ]
  },

  productos: {
    title: "producto",
    fields: [
      ["nombre", "Nombre del producto", "text", true],
      ["categoria", "Categoría", "select", true, ["Alimentos", "Medicamentos", "Higiene", "Accesorios", "Otros"]],
      ["marca", "Marca", "text", false],
      ["precio", "Precio", "number", true],
      ["stock", "Stock actual", "number", true],
      ["minimo", "Stock mínimo", "number", true],
      ["vencimiento", "Fecha de vencimiento", "date", false]
    ]
  },

  stock: {
    title: "actualización de stock",
    fields: [
      ["productoId", "Producto", "select", true, "productos"],
      ["cantidad", "Cantidad a agregar", "number", true]
    ]
  },

  ventas: {
    title: "venta",
    fields: [
      ["cliente_id", "Cliente", "select", true, "clientes"],
      ["productoId", "Producto", "select", true, "productos"],
      ["cantidad", "Cantidad", "number", true]
    ]
  },

  compras: {
    title: "compras",
    fields: [
      ["concepto", "Concepto / Proveedor", "text", true],
      ["producto_id", "Producto (opcional)", "select", false, "productos"],
      ["cantidad", "Cantidad", "number", true],
      ["total", "Total ($)", "number", true],
      ["fecha", "Fecha", "date", true]
    ]
  },

  internaciones: {
  title: "Atención veterinaria",
  fields: [
    ["mascota_id", "Mascota", "select", true, "mascotas"],
    ["fecha_ingreso", "Fecha de atención", "date", true],
    ["tipo", "Motivo de consulta", "text", true],
    ["diagnostico", "Diagnóstico", "text", false],
    ["tratamiento", "Tratamiento", "text", false],
    ["veterinario", "Veterinario", "text", false],
    ["fecha_egreso", "Próximo control", "date", false],
    ["estado", "Estado", "select", true, ["Pendiente", "En tratamiento", "Finalizada"]],
    ["observaciones", "Observaciones", "text", false]
  ]
},

  vacunas: {
    title: "vacuna / desparasitación",
    fields: [
      ["mascota_id", "Mascota", "select", true, "mascotas"],
      ["tipo", "Tipo", "select", true, ["Vacuna", "Desparasitación"]],
      ["producto", "Producto / Aplicación", "text", true],
      ["fecha", "Fecha de aplicación", "date", true],
      ["proxima_fecha", "Próxima fecha", "date", false]
    ]
  },

  deudas: {
    title: "deuda",
    fields: [
      ["cliente_id", "Cliente", "select", true, "clientes"],
      ["mascota_id", "Paciente (opcional)", "select", false, "mascotas"],
      ["concepto", "Concepto", "text", true],
      ["monto", "Monto ($)", "number", true],
      ["estado", "Estado", "select", true, ["Pendiente", "Saldada"]]
    ]
  }
};

function appendSelectOptions(select, options, selectedValue) {
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Seleccionar...";
  select.appendChild(placeholder);

  options.forEach(option => {
    const item = document.createElement("option");
    item.value = option.value;
    item.textContent = option.label;
    select.appendChild(item);
  });

  if (selectedValue !== undefined && selectedValue !== null) {
    select.value = String(selectedValue);
  }
}

function openModal(type, id = null) {

  currentType = type;
  editing = id;

  const config = configs[type];
  const rawRecord = id && data[type] ? data[type].find(item => item.id === id) : {};
  const record = { ...rawRecord };

  if (type === "mascotas" && id) {
    record.castrado = rawRecord.castrado ? "Sí" : "No";
    record.reproductor = rawRecord.reproductor ? "Sí" : "No";
    record.adoptado = rawRecord.adoptado ? "Sí" : "No";
  }

  document.getElementById("modalTitle").textContent = (id ? "Editar " : "Nuevo ") + config.title;

  const fields = document.getElementById("formFields");
  fields.replaceChildren();

  config.fields.forEach(([key, label, kind, required, options]) => {
    const wrapper = document.createElement("div");
    wrapper.className = "field";

    const fieldLabel = document.createElement("label");
    fieldLabel.textContent = label + (required ? " *" : "");
    fieldLabel.htmlFor = "f_" + key;
    wrapper.appendChild(fieldLabel);

    let input;

    if (kind === "select") {
      input = document.createElement("select");
      input.name = key;

      if (Array.isArray(options)) {
        appendSelectOptions(
          input,
          options.map(value => ({ value, label: value })),
          record[key]
        );
      } else {
        const values = options === "clientes"
          ? data.clientes.map(client => ({ value: client.id, label: client.nombre }))
          : options === "mascotas"
          ? data.mascotas.map(pet => ({ value: pet.id, label: pet.nombre }))
          : data.productos.map(product => ({ value: product.id, label: product.nombre }));

        appendSelectOptions(input, values, record[key]);
      }
    } else {
      input = document.createElement("input");
      input.name = key;
      input.type = kind;

      if (kind === "number") {
        input.min = type === "stock" || type === "ventas" || type === "compras" ? "1" : "0";
        input.step = key === "precio" || key === "total" || key === "monto" ? "0.01" : "1";
      }

      if (record[key] !== undefined && record[key] !== null) {
        input.value = kind === "date" ? String(record[key]).slice(0, 10) : record[key];
      }
    }

    input.id = "f_" + key;
    input.required = required;

    if ((type === "stock" || type === "ventas") && key === "productoId") {
      input.value = "";
    }

    if (type === "ventas" && key === "cliente_id") {
      input.value = "";
    }

    if (type === "stock" || type === "ventas") {
      wrapper.classList.add("full");
    }

    wrapper.appendChild(input);
    fields.appendChild(wrapper);
  });

  document.getElementById("modalBackdrop").classList.add("show");
}

function closeModal() {
  document.getElementById("modalBackdrop").classList.remove("show");
}


document.addEventListener("click", function(event) {
  const button = event.target.closest("[data-add]");

  if (!button) return;

  console.log("Se presionó:", button.dataset.add);
  openModal(button.dataset.add);
});
document.getElementById("closeModal").addEventListener("click", closeModal);
document.getElementById("cancelModal").addEventListener("click", closeModal);

document.getElementById("modalBackdrop").addEventListener("click", event => {
  if (event.target.id === "modalBackdrop") closeModal();
});

function getFormObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function saveRecord(form) {
  if (!supabaseClient || !currentUserId) {
    showToast("Iniciá sesión para guardar cambios.");
    return;
  }

  const values = getFormObject(form);
  let successMessage = "Registro guardado correctamente.";
  let alertProductId = null;

  if (currentType === "stock") {
    const quantity = Number(values.cantidad);

    if (!values.productoId || !Number.isInteger(quantity) || quantity <= 0) {
      showToast("Seleccioná un producto e ingresá una cantidad válida.");
      return;
    }

    const { error } = await supabaseClient.rpc("agregar_stock", {
      p_producto_id: values.productoId,
      p_cantidad: quantity
    });

    if (error) throw error;

    alertProductId = values.productoId;
    successMessage = "¡Stock actualizado correctamente!";

  } else if (currentType === "ventas") {
    const quantity = Number(values.cantidad);

    if (!values.cliente_id || !values.productoId || !Number.isInteger(quantity) || quantity <= 0) {
      showToast("Seleccioná un cliente, un producto y una cantidad válida.");
      return;
    }

    const { error } = await supabaseClient.rpc("registrar_venta", {
      p_cliente_id: values.cliente_id,
      p_producto_id: values.productoId,
      p_cantidad: quantity
    });

    if (error) throw error;

    alertProductId = values.productoId;
    successMessage = "Venta registrada correctamente.";

  } else {
    const table = currentType;
    const payload = { ...values };

    if (currentType === "productos") {
      payload.precio = Number(values.precio);
      payload.stock = Number(values.stock);
      payload.minimo = Number(values.minimo);
      payload.marca = values.marca || null;
      payload.vencimiento = values.vencimiento || null;

      if (!editing) {
        payload.codigo = "P" + Date.now().toString(36).toUpperCase();
      }

      alertProductId = editing || null;

    } else if (currentType === "clientes") {
      payload.email = values.email || null;
      payload.direccion = values.direccion || null;

    } else if (currentType === "mascotas") {
      payload.raza = values.raza || null;
      payload.edad = values.edad || null;
      payload.chip = values.chip || null;
      payload.castrado = values.castrado === "Sí";
      payload.reproductor = values.reproductor === "Sí";
      payload.adoptado = values.adoptado === "Sí";
      payload.comentario = values.comentario || null;

    } else if (currentType === "compras") {
      payload.producto_id = values.producto_id || null;
      payload.cantidad = Number(values.cantidad);
      payload.total = Number(values.total);

    } else if (currentType === "internaciones") {
  payload.fecha_egreso = values.fecha_egreso || null;
  payload.diagnostico = values.diagnostico || null;
  payload.tratamiento = values.tratamiento || null;
  payload.veterinario = values.veterinario || null;
  payload.observaciones = values.observaciones || null;

} else if (currentType === "vacunas") {
  payload.proxima_fecha = values.proxima_fecha || null;

} else if (currentType === "deudas") {
  payload.mascota_id = values.mascota_id || null;
  payload.monto = Number(values.monto);
}
    const request = editing
      ? supabaseClient.from(table).update(payload).eq("id", editing)
      : supabaseClient.from(table).insert(payload);

    const { data: savedRecord, error } = await request.select("id").single();

    if (error) throw error;

    if (currentType === "productos") {
      alertProductId = savedRecord.id;
    }

    successMessage = editing ? "Registro actualizado." : "Registro guardado correctamente.";
  }

  closeModal();
  form.reset();

  try {
    await loadData();
  } catch (error) {
    console.error("El cambio se guardó, pero no se pudo actualizar la vista.", error);
    showToast(`Se guardó el cambio, pero no se pudo recargar la información: ${friendlyError(error)}`);
    return;
  }

  showToast(successMessage);

  if (alertProductId) {
    notifyProductAlerts(alertProductId);
  }
}

document.getElementById("recordForm").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    await saveRecord(event.currentTarget);
  } catch (error) {
    reportError("No se pudo guardar el registro", error);
  }
});

function actionButtons(type, id) {
  return `<button class="action-btn" data-action="edit" data-type="${esc(type)}" data-id="${esc(id)}" title="Editar">✎</button><button class="action-btn delete" data-action="delete" data-type="${esc(type)}" data-id="${esc(id)}" title="Eliminar">⌫</button>`;
}

document.addEventListener("click", event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;

  const { action, type, id } = button.dataset;

  if (action === "edit") openModal(type, id);
  if (action === "delete") deleteRecord(type, id);
});

async function deleteRecord(type, id) {
  if (!confirm("¿Seguro que querés eliminar este registro?")) return;

  try {
    const { data: deletedRows, error } = await supabaseClient
      .from(type)
      .delete()
      .eq("id", id)
      .select("id");

    if (error) throw error;

    if (!deletedRows || deletedRows.length === 0) {
      throw new Error("No se encontró el registro o no tenés permiso para eliminarlo.");
    }

  } catch (error) {
    reportError("No se pudo eliminar el registro", error);
    return;
  }

  try {
    await loadData();
  } catch (error) {
    console.error("El registro se eliminó, pero no se pudo actualizar la vista.", error);
    showToast(`Se eliminó el registro, pero no se pudo recargar la información: ${friendlyError(error)}`);
    return;
  }

  showToast("Registro eliminado.");
}

function badgeStock(product) {
  if (product.stock <= 0) return '<span class="badge out">Agotado</span>';
  if (product.stock <= product.minimo) return '<span class="badge low">Stock bajo</span>';
  return '<span class="badge good">Normal</span>';
}

function emptyRow(columns) {
  return `<tr><td colspan="${columns}" class="empty">No hay registros para mostrar.</td></tr>`;
}

const EXPIRY_ALERT_DAYS = 30;

function getExpiryAlert(product) {
  if (!product.vencimiento) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const expiry = new Date(product.vencimiento + "T00:00:00");
  const days = Math.ceil((expiry - today) / 86400000);

  if (days < 0) {
    return `Vencido: ${product.nombre} (${formatDate(product.vencimiento)})`;
  }

  if (days <= EXPIRY_ALERT_DAYS) {
    return `Próximo a vencer: ${product.nombre} (${days === 0 ? "vence hoy" : "vence en " + days + " día(s)"})`;
  }

  return null;
}

function formatDate(value) {
  return value ? new Date(value + "T00:00:00").toLocaleDateString("es-AR") : "—";
}

function getProductAlerts(product) {
  const alerts = [];

  if (product.stock <= product.minimo) {
    alerts.push(`Stock bajo: ${product.nombre} (${product.stock} disponible(s), mínimo ${product.minimo})`);
  }

  const expiryAlert = getExpiryAlert(product);

  if (expiryAlert) alerts.push(expiryAlert);

  return alerts;
}

function notifyProductAlerts(id) {
  const product = data.productos.find(item => item.id === id);
  if (!product) return;

  const alerts = getProductAlerts(product);

  if (alerts.length) {
    showToast(alerts.join(" · "));
  }
}

function getInventoryAlerts() {
  return data.productos.flatMap(getProductAlerts);
}

function renderClientes() {
  const query = (document.getElementById("searchClientes").value || "").toLowerCase();

  const rows = data.clientes.filter(client =>
    (client.nombre + client.dni).toLowerCase().includes(query)
  );

  document.getElementById("clientesTable").innerHTML = rows.map(client =>
    `<tr><td><b>${esc(client.nombre)}</b></td><td>${esc(client.dni)}</td><td>${esc(client.telefono)}</td><td>${esc(client.email)}</td><td>${esc(client.direccion)}</td><td>${actionButtons("clientes", client.id)}</td></tr>`
  ).join("") || emptyRow(6);

  document.getElementById("clientesFoot").textContent =
    `Mostrando ${rows.length} de ${data.clientes.length} clientes`;
}

function renderMascotas() {
  const query = (document.getElementById("searchMascotas").value || "").toLowerCase();

  const rows = data.mascotas.filter(pet =>
    (pet.nombre + pet.especie + pet.dueno + (pet.chip || "")).toLowerCase().includes(query)
  );

  document.getElementById("mascotasTable").innerHTML = rows.map(pet => {
    const tags = [
      pet.castrado ? "Castrado" : "",
      pet.reproductor ? "Reproductor" : "",
      pet.adoptado ? "Adoptado" : ""
    ].filter(Boolean).join(" · ") || "—";

    return `<tr><td><b>🐾 ${esc(pet.nombre)}</b></td><td>${esc(pet.especie)} ${pet.raza ? "(" + esc(pet.raza) + ")" : ""}</td><td>${esc(pet.sexo)} · ${esc(pet.edad || "—")}</td><td>${esc(pet.chip || "—")}</td><td>${esc(tags)}</td><td>${esc(pet.comentario || "—")}</td><td>${esc(pet.dueno)}</td><td>${actionButtons("mascotas", pet.id)}</td></tr>`;
  }).join("") || emptyRow(8);

  document.getElementById("mascotasFoot").textContent =
    `Mostrando ${rows.length} de ${data.mascotas.length} mascotas`;
}

function renderProductos() {
  const query = (document.getElementById("searchProductos").value || "").toLowerCase();

  const rows = data.productos.filter(product =>
    (product.nombre + product.categoria + product.codigo).toLowerCase().includes(query)
  );

  document.getElementById("productosTable").innerHTML = rows.map(product =>
    `<tr><td>${esc(product.codigo)}</td><td><b>${esc(product.nombre)}</b></td><td>${esc(product.categoria)}</td><td>${esc(product.marca)}</td><td>${money(product.precio)}</td><td>${product.stock}</td><td>${formatDate(product.vencimiento)}</td><td>${badgeStock(product)}</td><td>${actionButtons("productos", product.id)}</td></tr>`
  ).join("") || emptyRow(9);

  document.getElementById("productosFoot").textContent =
    `Mostrando ${rows.length} de ${data.productos.length} productos`;
}

function renderStock() {
  document.getElementById("stockTable").innerHTML = data.productos.map(product =>
    `<tr><td><b>${esc(product.nombre)}</b></td><td>${esc(product.categoria)}</td><td>${product.stock}</td><td>${product.minimo}</td><td>${formatDate(product.vencimiento)}</td><td>${badgeStock(product)}</td></tr>`
  ).join("") || emptyRow(6);

  document.getElementById("stockTotal").textContent = data.productos.length;

  document.getElementById("stockLow").textContent =
    data.productos.filter(product => product.stock <= product.minimo).length;

  document.getElementById("stockUnits").textContent =
    data.productos.reduce((sum, product) => sum + product.stock, 0);
}

function renderVentas() {
  document.getElementById("ventasTable").innerHTML = data.ventas.map(sale =>
    `<tr><td>${formatDate(sale.fecha.slice(0, 10))}</td><td>${esc(sale.cliente)}</td><td>${esc(sale.producto)}</td><td>${sale.cantidad}</td><td><b>${money(sale.total)}</b></td></tr>`
  ).join("") || emptyRow(5);
}

function rendercompras() {
  document.getElementById("comprasTable").innerHTML = data.compras.map(buy =>
    `<tr><td>${formatDate(String(buy.fecha).slice(0, 10))}</td><td><b>${esc(buy.concepto)}</b></td><td>${esc(buy.producto)}</td><td>${buy.cantidad}</td><td><b>${money(buy.total)}</b></td><td>${actionButtons("compras", buy.id)}</td></tr>`
  ).join("") || emptyRow(6);
}

function renderInternaciones() {
  document.getElementById("internacionesTable").innerHTML =
    data.internaciones.map(stay =>
      `<tr>
        <td><b>🐾 ${esc(stay.mascota)}</b></td>
        <td>${formatDate(String(stay.fecha_ingreso || "").slice(0, 10))}</td>
        <td>${esc(stay.tipo || "—")}</td>
        <td>${esc(stay.diagnostico || "—")}</td>
        <td>${esc(stay.tratamiento || "—")}</td>
        <td>${esc(stay.veterinario || "—")}</td>
        <td>${formatDate(String(stay.fecha_egreso || "").slice(0, 10))}</td>
        <td>${esc(stay.estado || "—")}</td>
        <td>${esc(stay.observaciones || "—")}</td>
        <td>${actionButtons("internaciones", stay.id)}</td>
      </tr>`
    ).join("") || emptyRow(10);
}

function renderVacunas() {
  const query = (document.getElementById("searchVacunas").value || "").toLowerCase();
  const rows = data.vacunas.filter(v =>
    (v.mascota + v.tipo + v.producto).toLowerCase().includes(query)
  );

  document.getElementById("vacunasTable").innerHTML = rows.map(v =>
    `<tr><td>${formatDate(String(v.fecha).slice(0, 10))}</td><td><b>🐾 ${esc(v.mascota)}</b></td><td>${esc(v.tipo)}</td><td>${esc(v.producto)}</td><td>${formatDate(String(v.proxima_fecha || "").slice(0, 10))}</td><td>${actionButtons("vacunas", v.id)}</td></tr>`
  ).join("") || emptyRow(6);
}

function renderDeudas() {
  const fCliente = (document.getElementById("filterDeudaCliente").value || "").toLowerCase();
  const fPaciente = (document.getElementById("filterDeudaPaciente").value || "").toLowerCase();
  const minVal = document.getElementById("filterDeudaMin").value;
  const maxVal = document.getElementById("filterDeudaMax").value;

  const rows = data.deudas.filter(d => {
    const monto = Number(d.monto || 0);
    if (fCliente && !d.cliente.toLowerCase().includes(fCliente)) return false;
    if (fPaciente && !d.paciente.toLowerCase().includes(fPaciente)) return false;
    if (minVal !== "" && monto <= Number(minVal)) return false;
    if (maxVal !== "" && monto >= Number(maxVal)) return false;
    return true;
  });

  document.getElementById("deudasTable").innerHTML = rows.map(d =>
    `<tr><td><b>${esc(d.cliente)}</b></td><td>${esc(d.paciente)}</td><td>${esc(d.concepto)}</td><td><b>${money(d.monto)}</b></td><td><span class="badge ${d.estado === "Pendiente" ? "out" : "good"}">${esc(d.estado)}</span></td><td>${actionButtons("deudas", d.id)}</td></tr>`
  ).join("") || emptyRow(6);

  document.getElementById("deudasFoot").textContent =
    `Mostrando ${rows.length} de ${data.deudas.length} registros`;
}

function renderDashboard() {
  const lowStock = data.productos.filter(product => product.stock <= product.minimo);
  const alerts = getInventoryAlerts();

  document.getElementById("countClientes").textContent = data.clientes.length;
  document.getElementById("countMascotas").textContent = data.mascotas.length;
  document.getElementById("countProductos").textContent = data.productos.length;
  document.getElementById("countStockBajo").textContent = lowStock.length;
  document.getElementById("countAlertas").textContent = alerts.length;

  document.getElementById("alertDot").style.display = alerts.length ? "block" : "none";

  document.getElementById("lowStockTable").innerHTML = lowStock.slice(0, 5).map(product =>
    `<tr><td>${esc(product.nombre)}</td><td>${esc(product.categoria)}</td><td>${product.stock}</td><td>${badgeStock(product)}</td></tr>`
  ).join("") || emptyRow(4);

  document.getElementById("latestSalesTable").innerHTML = data.ventas.slice(0, 5).map(sale =>
    `<tr><td>${formatDate(sale.fecha.slice(0, 10))}</td><td>${esc(sale.cliente)}</td><td><b>${money(sale.total)}</b></td></tr>`
  ).join("") || emptyRow(3);
}

function renderReports() {
  const total = data.ventas.reduce((sum, sale) => sum + Number(sale.total), 0);

  document.getElementById("reportClientes").textContent = data.clientes.length;
  document.getElementById("reportMascotas").textContent = data.mascotas.length;
  document.getElementById("reportProductos").textContent = data.productos.length;
  document.getElementById("reportVentas").textContent = money(total);

  document.getElementById("reportStockText").textContent =
    `Hay ${data.productos.reduce((sum, product) => sum + product.stock, 0)} unidades disponibles. ` +
    `${data.productos.filter(product => product.stock <= product.minimo).length} productos necesitan reposición.`;
}

function renderAll() {
  renderClientes();
  renderMascotas();
  renderProductos();
  renderStock();
  renderVentas();
  rendercompras();
  renderInternaciones();
  renderVacunas();
  renderDeudas();
  renderDashboard();
  renderReports();
}

[
  ["searchClientes", renderClientes],
  ["searchMascotas", renderMascotas],
  ["searchProductos", renderProductos],
  ["searchVacunas", renderVacunas],
  ["filterDeudaCliente", renderDeudas],
  ["filterDeudaPaciente", renderDeudas],
  ["filterDeudaMin", renderDeudas],
  ["filterDeudaMax", renderDeudas]
].forEach(([id, render]) => {
  document.getElementById(id).addEventListener("input", render);
});

document.getElementById("clearDeudaFilters").addEventListener("click", () => {
  ["filterDeudaCliente", "filterDeudaPaciente", "filterDeudaMin", "filterDeudaMax"].forEach(id => {
    document.getElementById(id).value = "";
  });
  renderDeudas();
});

document.getElementById("alertButton").addEventListener("click", () => {
  const alerts = getInventoryAlerts();

  window.alert(alerts.length
    ? `Alertas de inventario:\n\n${alerts.map(message => "• " + message).join("\n")}`
    : "No hay alertas de inventario.");
});

document.getElementById("exportButton").addEventListener("click", () => {
  const summary = [
    ["REPORTE PATITAS"],
    ["Clientes", data.clientes.length],
    ["Mascotas", data.mascotas.length],
    ["Productos", data.productos.length],
    ["Total vendido", data.ventas.reduce((sum, sale) => sum + Number(sale.total), 0)],
    ["Productos con stock bajo", data.productos.filter(product => product.stock <= product.minimo).length]
  ];

  const csv = summary.map(row => row.join(";")).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "reporte_patitas.csv";
  link.click();

  URL.revokeObjectURL(url);
});
console.log("PATITAS JAVASCRIPT FUNCIONANDO");

renderAll();