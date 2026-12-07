import { searchInventory, createInventoryAdjustment, createInventoryRestock, createItemProduct, editItemProduct, getProductByBarcode, getProductSalesHistory, downloadLowStockExcel, getProductAlternatives } from "../api/inventory";
import { getProviders, getSections, getLabNames, getMethodNames } from "../api/getLists";
import { getUser } from "../utils/storage";
import { resendLatestReport } from "../api/cashcut";
import { formatDateMX } from "../utils/date";


export async function renderInventory(container) {
    let products = [];
    let providers = [];
    let sections = [];
    let labNames = [];
    let selectedProduct = null;
    let feedbackTimeout = null;
    let currentOffset = 0;
    let totalProducts = 0;
    const PAGE_SIZE = 10;

    function buildPageButtons(current, total) {
        let start = Math.max(1, current - 4);
        let end   = Math.min(total, start + 9);
        if (end - start < 9) start = Math.max(1, end - 9);
        const pages = [];
        for (let i = start; i <= end; i++) pages.push(i);
        return pages.map(p =>
            `<button class="page-num ${p === current ? "page-active" : ""}" data-page="${p}">${p}</button>`
        ).join("");
    }

    const user = getUser();
    const newButton = user && [1, 2].includes(user.role_id) ? `
        <div class="inventory-modal-actions">
            <div class="inventory-actions">
                <button id="btn-create">Nuevo Producto</button>
                <button data-page="batches">Lotes</button>
                <button id="btn-export-low-stock">Exportar por agotarse</button>
                <button id="btn-send-report">Enviar Reporte</button>
            </div>
        </div>
    ` : "";

    container.innerHTML = `
        <div class="page">
            <h2>Inventario</h2>

            <div class="inventory-toolbar card">
                <div class="inventory-filters">
                    <div>
                        <label for="inventory-search">Buscar:</label>
                        <input type="text" id="inventory-search" placeholder="Busqueda"/>
                    </div>
                    ${newButton}
                    <label>
                        <input type="checkbox" id="low-stock-filter"/>
                        Productos por agotarse
                    </label>
                </div>
            </div>

            <!-- Modal historial de ventas -->
            <div class="inventory-modal hidden" id="history-modal">
                <div class="inventory-modal-content">
                    <h3 id="history-modal-title">Historial de Ventas</h3>
                    <div id="history-modal-body"></div>
                    <div class="inventory-modal-actions">
                        <button id="history-modal-close" class="btn btn-secondary">Cerrar</button>
                    </div>
                </div>
            </div>

            <div id="inventory-list" class="inventory-list">
                <p>Sin resultados.</p>
            </div>

            <div class="inventory-modal hidden" id="inventory-modal">
                <div class="inventory-modal-content">
                    <h3 id="modal-modal-title">Movimiento</h3>
                    <p id="inventory-product-label"></p>

                    <!-- Ajuste -->
                    <div id="adjustment-fields" class="form-grid">
                        <div class="form-group">
                            <label for="adjustment-type">Tipo</label>
                            <select id="adjustment-type">
                                <option value="SALIDA">Salida</option>
                                <option value="ENTRADA">Entrada</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="adjustment-quantity">Cantidad</label>
                            <input type="number" id="adjustment-quantity" min="1"/>
                        </div>
                        <div class="form-group full">
                            <label for="adjustment-reason">Motivo</label>
                            <input type="text" id="adjustment-reason" placeholder="Motivo del movimiento"/>
                        </div>
                    </div>

                    <!-- Resurtir -->
                    <div id="restock-fields" class="form-grid hidden">
                        <div class="form-group">
                            <label for="restock-quantity">Cantidad</label>
                            <input type="number" id="restock-quantity" min="1"/>
                        </div>
                        <div class="form-group">
                            <label for="restock-unit-cost">Costo unitario</label>
                            <input type="text" id="restock-unit-cost" class="money-input" inputmode="decimal" placeholder="0.00"/>
                        </div>
                        <div class="form-group">
                            <label for="restock-sell-price">Precio de venta</label>
                            <input type="text" id="restock-sell-price" class="money-input" inputmode="decimal" placeholder="0.00"/>
                        </div>
                        <div class="form-group">
                            <label for="restock-provider">Proveedor</label>
                            <select id="restock-provider">
                                <option value="">Selecciona un proveedor</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="restock-lot">Lote</label>
                            <input type="text" id="restock-lot" placeholder="Número de lote"/>
                        </div>
                        <div class="form-group">
                            <label for="restock-expiration">Fecha de caducidad</label>
                            <input type="date" id="restock-expiration"/>
                        </div>
                    </div>

                    <!-- Nuevo producto -->
                    <div id="new-product-fields" class="form-grid hidden">
                        <div class="form-group">
                            <label for="new-product-barcode">Codigo de barras</label>
                            <input type="text" id="new-product-barcode" placeholder="Codigo de barras"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-name">Nombre</label>
                            <input type="text" id="new-product-name" placeholder="Nombre del producto"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-formula">Formula</label>
                            <input type="text" id="new-product-formula" placeholder="Formula del producto"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-lab">Laboratorio</label>
                            <input type="text" id="new-product-lab" list="new-product-lab-list" placeholder="Laboratorio"/>
                            <datalist id="new-product-lab-list"></datalist>
                        </div>
                        <div class="form-group">
                            <label for="new-product-method">Via</label>
                            <input type="text" id="new-product-method" list="new-product-method-list" placeholder="Via de administracion"/>
                            <datalist id="new-product-method-list"></datalist>
                        </div>
                        <div class="form-group">
                            <label for="new-product-cost">Costo de Compra</label>
                            <input type="number" id="new-product-cost" min="0" placeholder="$0.00"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-price">Precio de Venta</label>
                            <input type="number" id="new-product-price" min="0" placeholder="$0.00"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-stock">Stock</label>
                            <input type="number" id="new-product-stock" min="0" placeholder="Cantidad en stock"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-minStock">Stock minimo</label>
                            <input type="number" id="new-product-minStock" min="0" placeholder="Minimo de stock"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-section">Seccion</label>
                            <select id="new-product-section">
                                <option value="">Selecciona una Seccion</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="new-product-provider">Proveedor</label>
                            <select id="new-product-provider">
                                <option value="">Selecciona un Proveedor</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="new-product-lot">Lote</label>
                            <input type="text" id="new-product-lot" placeholder="Número de lote"/>
                        </div>
                        <div class="form-group">
                            <label for="new-product-expiration">Fecha de caducidad</label>
                            <input type="date" id="new-product-expiration"/>
                        </div>
                        <div class="form-group full">
                            <label for="new-product-content">Contenido</label>
                            <input type="text" id="new-product-content" placeholder="Ej. 10 tabletas, 30ml, etc."/>
                        </div>
                        <div class="form-group full checkbox-group">
                            <input type="checkbox" id="new-product-is-service" />
                            <label for="new-product-is-service">Es servicio (no descuenta stock)</label>
                        </div>
                        <div class="form-group full">
                            <label for="new-product-alt-search">Alternos</label>
                            <div class="alt-picker" id="new-product-alt-picker">
                                <input type="text" id="new-product-alt-search" placeholder="Buscar producto por nombre, fórmula o código..." autocomplete="off"/>
                                <div class="alt-picker-results hidden"></div>
                            </div>
                            <div class="alt-chips" id="new-product-alt-chips"></div>
                        </div>
                    </div>

                    <!-- Editar producto -->
                    <div id="edit-product-fields" class="form-grid hidden">
                        <div class="form-group">
                            <label for="edit-product-name">Nombre</label>
                            <input type="text" id="edit-product-name" placeholder="Nombre del producto"/>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-formula">Formula</label>
                            <input type="text" id="edit-product-formula" placeholder="Formula del producto"/>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-lab">Laboratorio</label>
                            <input type="text" id="edit-product-lab" list="edit-product-lab-list" placeholder="Laboratorio"/>
                            <datalist id="edit-product-lab-list"></datalist>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-method">Via</label>
                            <input type="text" id="edit-product-method" list="edit-product-method-list" placeholder="Via de administracion"/>
                            <datalist id="edit-product-method-list"></datalist>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-cost">Costo de Compra</label>
                            <input type="number" id="edit-product-cost" min="0" placeholder="$0.00"/>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-price">Precio de Venta</label>
                            <input type="number" id="edit-product-price" min="0" placeholder="$0.00"/>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-minStock">Stock minimo</label>
                            <input type="number" id="edit-product-minStock" min="0" placeholder="Minimo de stock"/>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-section">Seccion</label>
                            <select id="edit-product-section">
                                <option value="">Selecciona una Seccion</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="edit-product-provider">Proveedor</label>
                            <select id="edit-product-provider">
                                <option value="">Selecciona un Proveedor</option>
                            </select>
                        </div>
                        <div class="form-group full">
                            <label for="edit-product-content">Contenido</label>
                            <input type="text" id="edit-product-content" placeholder="Ej. 10 tabletas, 30ml, etc."/>
                        </div>
                        <div class="form-group full checkbox-group">
                            <input type="checkbox" id="edit-product-is-service" />
                            <label for="edit-product-is-service">Es servicio (no descuenta stock)</label>
                        </div>
                        <div class="form-group full">
                            <label for="edit-product-alt-search">Alternos</label>
                            <div class="alt-picker" id="edit-product-alt-picker">
                                <input type="text" id="edit-product-alt-search" placeholder="Buscar producto por nombre, fórmula o código..." autocomplete="off"/>
                                <div class="alt-picker-results hidden"></div>
                            </div>
                            <div class="alt-chips" id="edit-product-alt-chips"></div>
                        </div>
                    </div>

                    <p id="inventory-modal-error" class="modal-message"></p>
                    <div class="inventory-modal-actions">
                        <button id="modal-confirm-btn">Confirmar</button>
                        <button id="modal-cancel-btn" class="btn btn-secondary">Cancelar</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    const searchInput = document.getElementById("inventory-search");
    const lowStockCheckbox = document.getElementById("low-stock-filter");
    const listEl = document.getElementById("inventory-list");
    const modalEl = document.getElementById("inventory-modal");
    const modalTitleEl = document.getElementById("modal-modal-title");
    const productLabelEl = document.getElementById("inventory-product-label");
    const modalErrorEl = document.getElementById("inventory-modal-error");
    const adjustmentFields = document.getElementById("adjustment-fields");
    const restockFields = document.getElementById("restock-fields");
    const newProductFields = document.getElementById("new-product-fields");
    const editProductFields = document.getElementById("edit-product-fields");

    const adjustmentTypeEl = document.getElementById("adjustment-type");
    const adjustmentQuantityInputEl = document.getElementById("adjustment-quantity");
    const adjustmentReasonInputEl = document.getElementById("adjustment-reason");

    const restockQuantityEl = document.getElementById("restock-quantity");
    const restockUnitCostEl = document.getElementById("restock-unit-cost");
    const restockSellPriceEl = document.getElementById("restock-sell-price");
    const restockProviderEl = document.getElementById("restock-provider");
    const restockLotEl = document.getElementById("restock-lot");
    const restockExpirationEl = document.getElementById("restock-expiration");

    const createBarcodeEl = document.getElementById("new-product-barcode");
    const createNameEl = document.getElementById("new-product-name");
    const createFormulaEl = document.getElementById("new-product-formula");
    const createLabEl = document.getElementById("new-product-lab");
    const createLabListEl = document.getElementById("new-product-lab-list");
    const createMethodEl = document.getElementById("new-product-method");
    const createMethodListEl = document.getElementById("new-product-method-list");
    const createCostEl = document.getElementById("new-product-cost");
    const createSellEl = document.getElementById("new-product-price");
    const createStockEl = document.getElementById("new-product-stock");
    const createMinStockEl = document.getElementById("new-product-minStock");
    const createSectionEl = document.getElementById("new-product-section");
    const createProviderEl = document.getElementById("new-product-provider");
    const createLotEl = document.getElementById("new-product-lot");
    const createExpirationEl = document.getElementById("new-product-expiration");
    const createContentEl = document.getElementById("new-product-content");
    const createIsServiceEl = document.getElementById("new-product-is-service");
    const createBtn = document.getElementById("btn-create");

    const editNameEl = document.getElementById("edit-product-name");
    const editFormulaEl = document.getElementById("edit-product-formula");
    const editLabEl = document.getElementById("edit-product-lab");
    const editLabListEl = document.getElementById("edit-product-lab-list");
    const editMethodEl = document.getElementById("edit-product-method");
    const editMethodListEl = document.getElementById("edit-product-method-list");
    const editCostEl = document.getElementById("edit-product-cost");
    const editSellEl = document.getElementById("edit-product-price");
    const editMinStockEl = document.getElementById("edit-product-minStock");
    const editSectionEl = document.getElementById("edit-product-section");
    const editProviderEl = document.getElementById("edit-product-provider");
    const editContentEl = document.getElementById("edit-product-content");
    const editIsServiceEl = document.getElementById("edit-product-is-service");

    const confirmBtn = document.getElementById("modal-confirm-btn");
    const cancelBtn = document.getElementById("modal-cancel-btn");

    let currentMode = null;

    function escapeHtml(str) {
        return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    // Searchable dropdown of existing products + chips of registered alternatives
    function createAltPicker(prefix) {
        const root = document.getElementById(`${prefix}-alt-picker`);
        const input = document.getElementById(`${prefix}-alt-search`);
        const resultsEl = root.querySelector(".alt-picker-results");
        const chipsEl = document.getElementById(`${prefix}-alt-chips`);
        let selected = [];
        let excludeId = null;
        let debounce = null;
        let requestSeq = 0;
        let loaded = true;

        function label(p) {
            const extra = [p.formula, p.lab_name, p.content].filter(Boolean).map(escapeHtml).join(" · ");
            return `${escapeHtml(p.name)}${extra ? ` <small>${extra}</small>` : ""}`;
        }

        function renderChips() {
            if (!selected.length) {
                chipsEl.innerHTML = `<span class="alt-chips-empty">Sin alternos registrados</span>`;
                return;
            }
            chipsEl.innerHTML = selected.map(p => `
                <span class="alt-chip" data-id="${p.id}">
                    ${label(p)}
                    <button type="button" title="Quitar alterno">&times;</button>
                </span>`).join("");
            chipsEl.querySelectorAll(".alt-chip button").forEach(btn => {
                btn.addEventListener("click", () => {
                    const id = Number(btn.closest(".alt-chip").dataset.id);
                    selected = selected.filter(p => p.id !== id);
                    renderChips();
                });
            });
        }

        function addSelected(list) {
            const taken = new Set(selected.map(p => p.id));
            list.forEach(p => {
                if (p.id !== excludeId && !taken.has(p.id)) {
                    selected.push(p);
                    taken.add(p.id);
                }
            });
            renderChips();
        }

        function hideResults() {
            resultsEl.classList.add("hidden");
            resultsEl.innerHTML = "";
        }

        async function runSearch() {
            const q = input.value.trim();
            if (!q) { hideResults(); return; }
            const seq = ++requestSeq;
            try {
                const result = await searchInventory(q, false, 0);
                if (seq !== requestSeq) return;
                const taken = new Set(selected.map(p => p.id));
                const items = result.items.filter(p => p.id !== excludeId && !taken.has(p.id));
                resultsEl.innerHTML = items.length
                    ? items.map((p, i) => `<div class="alt-picker-option" data-i="${i}">${label(p)}</div>`).join("")
                    : `<div class="alt-picker-empty">Sin resultados</div>`;
                resultsEl.classList.remove("hidden");
                resultsEl.querySelectorAll(".alt-picker-option").forEach(opt => {
                    // mousedown so it fires before the input blur hides the list
                    opt.addEventListener("mousedown", async (e) => {
                        e.preventDefault();
                        const p = items[Number(opt.dataset.i)];
                        addSelected([{ id: p.id, name: p.name, formula: p.formula, lab_name: p.lab_name, content: p.content }]);
                        input.value = "";
                        hideResults();
                        // Alternatives are transitive: bring in the picked product's own alternatives too
                        try {
                            addSelected(await getProductAlternatives(p.id));
                        } catch { /* group will still be merged by the backend on save */ }
                    });
                });
            } catch {
                hideResults();
            }
        }

        input.addEventListener("input", () => {
            clearTimeout(debounce);
            debounce = setTimeout(runSearch, 250);
        });
        input.addEventListener("focus", () => { if (input.value.trim()) runSearch(); });
        input.addEventListener("blur", () => setTimeout(hideResults, 150));

        return {
            reset(productId = null) {
                excludeId = productId;
                loaded = true;
                selected = [];
                input.value = "";
                hideResults();
                renderChips();
            },
            async load(productId) {
                this.reset(productId);
                loaded = false;
                chipsEl.innerHTML = `<span class="alt-chips-empty">Cargando alternos...</span>`;
                let list = null;
                try {
                    list = await getProductAlternatives(productId);
                } catch {
                    chipsEl.innerHTML = `<span class="alt-chips-empty">No se pudieron cargar los alternos</span>`;
                }
                if (excludeId !== productId || !list) return;
                selected = list;
                loaded = true;
                renderChips();
            },
            // null = alternatives not loaded yet -> backend leaves them untouched
            getIds() {
                return loaded ? selected.map(p => p.id) : null;
            },
        };
    }

    const newAltPicker = createAltPicker("new-product");
    const editAltPicker = createAltPicker("edit-product");

    function hideAllFields() {
        adjustmentFields.classList.add("hidden");
        restockFields.classList.add("hidden");
        newProductFields.classList.add("hidden");
        editProductFields.classList.add("hidden");
    }

    async function loadLists() {
        try {
            [providers, sections, labNames] = await Promise.all([
                getProviders(), getSections(), getLabNames()
            ]);

            restockProviderEl.innerHTML = `<option value="">Selecciona un proveedor</option>`;
            createProviderEl.innerHTML = `<option value="">Selecciona un proveedor</option>`;
            editProviderEl.innerHTML = `<option value="">Selecciona un proveedor</option>`;
            providers.forEach(provider => {
                [restockProviderEl, createProviderEl, editProviderEl].forEach(sel => {
                    const opt = document.createElement("option");
                    opt.value = provider.id;
                    opt.textContent = provider.name;
                    sel.appendChild(opt);
                });
            });

            createSectionEl.innerHTML = `<option value="">Selecciona una seccion</option>`;
            editSectionEl.innerHTML = `<option value="">Selecciona una seccion</option>`;
            sections.forEach(section => {
                [createSectionEl, editSectionEl].forEach(sel => {
                    const opt = document.createElement("option");
                    opt.value = section.id;
                    opt.textContent = section.name;
                    sel.appendChild(opt);
                });
            });

            createLabListEl.innerHTML = "";
            editLabListEl.innerHTML = "";
            labNames.forEach(lab => {
                [createLabListEl, editLabListEl].forEach(dl => {
                    const opt = document.createElement("option");
                    opt.value = lab.lab_name;
                    dl.appendChild(opt);
                });
            });

            // Load method (via) suggestions — fetched after other lists since less critical
            getMethodNames().then(methods => {
                createMethodListEl.innerHTML = "";
                editMethodListEl.innerHTML = "";
                methods.forEach(m => {
                    [createMethodListEl, editMethodListEl].forEach(dl => {
                        const opt = document.createElement("option");
                        opt.value = m.method;
                        dl.appendChild(opt);
                    });
                });
            }).catch(() => {});

        } catch (error) {
            console.error("Error cargando listas:", error);
        }
    }

    async function loadInventory() {
        const query = searchInput.value.trim();
        const lowStock = lowStockCheckbox.checked;
        const user = getUser();

        const adjustButtons = user && [1, 2].includes(user.role_id) ? `
            <div class="inventory-actions">
                <button class="btn-edit">Editar</button>
                <button class="btn-adjust">Ajuste</button>
                <button class="btn-restock">Resurtir</button>
            </div>
        ` : "";

        const actionDiv = user && [1, 2].includes(user.role_id) ? `<div>Acciones</div>` : "";

        try {
            const result = await searchInventory(query, lowStock, currentOffset);
            products = result.items;
            totalProducts = result.total;

            if (!products.length) {
                listEl.innerHTML = `<p>Sin resultados.</p>`;
                return;
            }

            const totalPages = Math.ceil(totalProducts / PAGE_SIZE);
            const currentPage = Math.floor(currentOffset / PAGE_SIZE) + 1;

            listEl.innerHTML = `
                <div class="inventory-table">
                    <div class="inventory-header">
                        <div>Descripción</div>
                        <div>Formula</div>
                        <div>Laboratorio</div>
                        <div>Ubicacion</div>
                        <div>Stock</div>
                        <div>Precio</div>
                        ${actionDiv}
                    </div>
                    ${products.map((product, index) => `
                        <div class="inventory-row" data-index="${index}">
                            <div>
                                ${product.name}
                                ${product.content ? `<br/><small>${product.content}</small>` : ""}
                            </div>
                            <div>${product.formula || ""}</div>
                            <div>${product.lab_name || ""}</div>
                            <div>${product.section_name || ""}</div>
                            <div>${product.stock}</div>
                            <div>$${product.price_sell}</div>
                            ${adjustButtons}
                        </div>
                    `).join("")}
                </div>
                <div class="inventory-pagination">
                    <button id="page-first" ${currentOffset === 0 ? "disabled" : ""} title="Primera página">&#8676;</button>
                    <button id="page-prev"  ${currentOffset === 0 ? "disabled" : ""} title="Anterior">&#8592;</button>
                    ${buildPageButtons(currentPage, totalPages)}
                    <button id="page-next"  ${currentOffset + PAGE_SIZE >= totalProducts ? "disabled" : ""} title="Siguiente">&#8594;</button>
                    <button id="page-last"  ${currentOffset + PAGE_SIZE >= totalProducts ? "disabled" : ""} title="Última página">&#8677;</button>
                </div>`;

            document.getElementById("page-first")?.addEventListener("click", () => {
                currentOffset = 0;
                loadInventory();
            });
            document.getElementById("page-prev")?.addEventListener("click", () => {
                currentOffset = Math.max(0, currentOffset - PAGE_SIZE);
                loadInventory();
            });
            document.getElementById("page-next")?.addEventListener("click", () => {
                currentOffset += PAGE_SIZE;
                loadInventory();
            });
            document.getElementById("page-last")?.addEventListener("click", () => {
                currentOffset = (totalPages - 1) * PAGE_SIZE;
                loadInventory();
            });
            document.querySelectorAll(".page-num").forEach(btn => {
                btn.addEventListener("click", () => {
                    currentOffset = (Number(btn.dataset.page) - 1) * PAGE_SIZE;
                    loadInventory();
                });
            });

            document.querySelectorAll(".inventory-row").forEach((row) => {
                row.style.cursor = "pointer";
                row.addEventListener("click", (e) => {
                    if (e.target.closest("button")) return;
                    const index = Number(row.dataset.index);
                    openHistoryModal(products[index]);
                });
            });

            document.querySelectorAll(".btn-adjust").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const index = Number(btn.closest(".inventory-row").dataset.index);
                    openAdjustmentModal(products[index]);
                });
            });

            document.querySelectorAll(".btn-restock").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const index = Number(btn.closest(".inventory-row").dataset.index);
                    openRestockModal(products[index]);
                });
            });

            document.querySelectorAll(".btn-edit").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const index = Number(btn.closest(".inventory-row").dataset.index);
                    openEditProductModal(products[index]);
                });
            });

        } catch (error) {
            listEl.innerHTML = `<p class="error">Error cargando inventario: ${error.message}</p>`;
        }
    }

    function openAdjustmentModal(product) {
        selectedProduct = product;
        currentMode = "adjustment";
        modalTitleEl.textContent = "Ajuste de inventario";
        productLabelEl.textContent = `${product.name} | Stock actual: ${product.stock}`;
        hideAllFields();
        adjustmentFields.classList.remove("hidden");
        adjustmentTypeEl.value = "SALIDA";
        adjustmentQuantityInputEl.value = "";
        adjustmentReasonInputEl.value = "";
        confirmBtn.textContent = "Confirmar";
        cancelBtn.textContent = "Cancelar";
        clearModalMessage();
        modalEl.classList.remove("hidden");
    }

    function openRestockModal(product) {
        selectedProduct = product;
        currentMode = "restock";
        modalTitleEl.textContent = "Reabastecer producto";
        productLabelEl.textContent = `${product.name} | Stock actual: ${product.stock}`;
        hideAllFields();
        restockFields.classList.remove("hidden");
        restockQuantityEl.value = "";
        restockUnitCostEl.value = product.cost;
        restockSellPriceEl.value = product.price_sell;
        restockProviderEl.value = product.provider_id ? String(product.provider_id) : "";
        restockLotEl.value = "";
        restockExpirationEl.value = "";
        confirmBtn.textContent = "Confirmar";
        cancelBtn.textContent = "Cancelar";
        clearModalMessage();
        modalEl.classList.remove("hidden");
    }

    function openNewProductModal() {
        currentMode = "create";
        selectedProduct = null;
        modalTitleEl.textContent = "Nuevo producto";
        productLabelEl.textContent = "";
        hideAllFields();
        newProductFields.classList.remove("hidden");
        createBarcodeEl.value = "";
        createNameEl.value = "";
        createFormulaEl.value = "";
        createLabEl.value = "";
        createMethodEl.value = "";
        createCostEl.value = "";
        createSellEl.value = "";
        createStockEl.value = "";
        createMinStockEl.value = "";
        createSectionEl.value = "";
        createProviderEl.value = "";
        createLotEl.value = "";
        createExpirationEl.value = "";
        createContentEl.value = "";
        createIsServiceEl.checked = false;
        newAltPicker.reset();
        confirmBtn.textContent = "Crear";
        cancelBtn.textContent = "Cancelar";
        clearModalMessage();
        modalEl.classList.remove("hidden");
        setTimeout(() => createBarcodeEl.focus(), 50);
    }

    function openEditProductModal(product) {
        selectedProduct = product;
        currentMode = "edit";
        modalTitleEl.textContent = "Editar producto";
        productLabelEl.textContent = "";
        hideAllFields();
        editProductFields.classList.remove("hidden");
        editNameEl.value = product.name;
        editFormulaEl.value = product.formula;
        editLabEl.value = product.lab_name;
        editMethodEl.value = product.method;
        editCostEl.value = product.cost;
        editSellEl.value = product.price_sell;
        editMinStockEl.value = product.min_stock;
        editProviderEl.value = String(product.provider_id ?? "");
        editSectionEl.value = String(product.section_id ?? "");
        editContentEl.value = product.content || "";
        editIsServiceEl.checked = product.is_service || false;
        editAltPicker.load(product.id);
        confirmBtn.textContent = "Guardar";
        cancelBtn.textContent = "Cancelar";
        clearModalMessage();
        modalEl.classList.remove("hidden");
    }

    function closeModal() {
        selectedProduct = null;
        currentMode = null;
        modalEl.classList.add("hidden");
    }

    function showModalMessage(message, type = "error") {
        modalErrorEl.textContent = message;
        modalErrorEl.className = `modal-message ${type}`;
        if (feedbackTimeout) clearTimeout(feedbackTimeout);
        feedbackTimeout = setTimeout(() => {
            modalErrorEl.textContent = "";
            modalErrorEl.className = "modal-message";
        }, 2500);
    }

    function clearModalMessage() {
        if (feedbackTimeout) {
            clearTimeout(feedbackTimeout);
            feedbackTimeout = null;
        }
        modalErrorEl.textContent = "";
        modalErrorEl.className = "modal-message";
    }

    async function handleConfirm() {
        clearModalMessage();
        try {
            if (currentMode === "adjustment") {
                if (!selectedProduct) return;
                const payload = {
                    product_id: selectedProduct.id,
                    adjustment_type: adjustmentTypeEl.value,
                    quantity: Number(adjustmentQuantityInputEl.value),
                    reason: adjustmentReasonInputEl.value.trim()
                };
                await createInventoryAdjustment(payload);
                closeModal();
                await loadInventory();
            }

            if (currentMode === "restock") {
                if (!selectedProduct) return;
                if (!restockProviderEl.value) {
                    showModalMessage("Selecciona un proveedor", "error");
                    return;
                }
                const payload = {
                    product_id: selectedProduct.id,
                    quantity: Number(restockQuantityEl.value),
                    unit_cost: Number(restockUnitCostEl.value),
                    sell_price: Number(restockSellPriceEl.value),
                    provider_id: Number(restockProviderEl.value),
                    lot: restockLotEl.value.trim(),
                    expiration_date: restockExpirationEl.value || null
                };
                await createInventoryRestock(payload);
                closeModal();
                await loadInventory();
            }

            if (currentMode === "create") {
                const payload = {
                    barcode: createBarcodeEl.value.trim(),
                    name: createNameEl.value.trim(),
                    formula: createFormulaEl.value.trim(),
                    lab_name: createLabEl.value.trim(),
                    method: createMethodEl.value.trim(),
                    unit_cost: Number(createCostEl.value),
                    sell_price: Number(createSellEl.value),
                    stock: Number(createStockEl.value),
                    min_stock: Number(createMinStockEl.value),
                    section_id: Number(createSectionEl.value),
                    provider_id: Number(createProviderEl.value),
                    lot: createLotEl.value.trim(),
                    expiration_date: createExpirationEl.value || null,
                    content: createContentEl.value.trim() || null,
                    is_service: createIsServiceEl.checked,
                    alternatives: newAltPicker.getIds()
                };
                await createItemProduct(payload);
                openNewProductModal();
                showModalMessage("Producto creado correctamente", "success");
            }

            if (currentMode === "edit") {
                const payload = {
                    product_id: selectedProduct.id,
                    name: editNameEl.value.trim(),
                    formula: editFormulaEl.value.trim(),
                    lab_name: editLabEl.value.trim(),
                    method: editMethodEl.value.trim(),
                    unit_cost: Number(editCostEl.value),
                    sell_price: Number(editSellEl.value),
                    min_stock: Number(editMinStockEl.value),
                    section_id: Number(editSectionEl.value),
                    provider_id: Number(editProviderEl.value),
                    content: editContentEl.value.trim() || null,
                    is_service: editIsServiceEl.checked,
                    alternatives: editAltPicker.getIds()
                };
                await editItemProduct(payload);
                closeModal();
                await loadInventory();
            }

        } catch (error) {
            showModalMessage(error.message || "Error al procesar el movimiento", "error");
        }
    }

    // Shows a modal asking whether to restock an existing product instead of creating a duplicate
    function askRestockInstead(product) {
        return new Promise((resolve) => {
            const overlay = document.createElement("div");
            overlay.className = "ticket-modal-overlay";
            overlay.innerHTML = `
                <div class="ticket-modal">
                    <p class="ticket-modal-msg">Ya existe un producto con este código:</p>
                    <p style="font-weight:700;margin:6px 0">${product.name}</p>
                    <p style="font-size:13px;color:#6b7280">Stock actual: ${product.stock}</p>
                    <p class="ticket-modal-msg" style="margin-top:10px">¿Deseas resurtirlo en lugar de crear uno nuevo?</p>
                    <div class="ticket-modal-actions">
                        <button id="ask-restock-yes">Sí, resurtir</button>
                        <button id="ask-restock-no" class="secondary">No, continuar</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);
            overlay.querySelector("#ask-restock-yes").addEventListener("click", () => {
                overlay.remove();
                resolve(true);
            });
            overlay.querySelector("#ask-restock-no").addEventListener("click", () => {
                overlay.remove();
                resolve(false);
            });
        });
    }

    // Checks barcode on blur — if it already exists, offer to restock instead
    createBarcodeEl.addEventListener("blur", async () => {
        const barcode = createBarcodeEl.value.trim();
        if (!barcode) return;
        try {
            const existing = await getProductByBarcode(barcode);
            const wantsRestock = await askRestockInstead(existing);
            if (wantsRestock) {
                closeModal();
                openRestockModal(existing);
            }
        } catch {
            // 404 = barcode is new, let the user proceed with creation
        }
    });

    searchInput.addEventListener("input", () => { currentOffset = 0; loadInventory(); });
    lowStockCheckbox.addEventListener("change", () => { currentOffset = 0; loadInventory(); });
    confirmBtn.addEventListener("click", handleConfirm);
    cancelBtn.addEventListener("click", closeModal);
    if (createBtn) {
        createBtn.addEventListener("click", openNewProductModal);
    }

    const historyModal = document.getElementById("history-modal");
    const historyModalTitle = document.getElementById("history-modal-title");
    const historyModalBody = document.getElementById("history-modal-body");
    document.getElementById("history-modal-close").addEventListener("click", () => {
        historyModal.classList.add("hidden");
    });

    async function openHistoryModal(product) {
        historyModalTitle.textContent = `Historial — ${product.name}`;
        historyModalBody.innerHTML = `<p>Cargando...</p>`;
        historyModal.classList.remove("hidden");
        try {
            const rows = await getProductSalesHistory(product.id);
            if (!rows.length) {
                historyModalBody.innerHTML = `<p>Sin ventas registradas para este producto.</p>`;
                return;
            }
            historyModalBody.innerHTML = `
                <div class="inventory-table" style="max-height:400px;overflow-y:auto;">
                    <div class="inventory-header" style="grid-template-columns:repeat(5,1fr);">
                        <div>Fecha</div>
                        <div>Cant.</div>
                        <div>Precio unit.</div>
                        <div>Total</div>
                        <div>Vendido por</div>
                    </div>
                    ${rows.map(r => `
                        <div class="inventory-row" style="grid-template-columns:repeat(5,1fr);cursor:default;">
                            <div>${formatDateMX(r.date)}</div>
                            <div>${r.qty}</div>
                            <div>$${Number(r.unit_price).toFixed(2)}</div>
                            <div>$${Number(r.line_total).toFixed(2)}</div>
                            <div>${r.sold_by}</div>
                        </div>
                    `).join("")}
                </div>`;
        } catch (e) {
            historyModalBody.innerHTML = `<p class="error">Error al cargar historial: ${e.message}</p>`;
        }
    }

    const exportBtn = document.getElementById("btn-export-low-stock");
    if (exportBtn) {
        exportBtn.addEventListener("click", async () => {
            exportBtn.disabled = true;
            exportBtn.textContent = "Exportando...";
            try {
                await downloadLowStockExcel();
            } catch (e) {
                alert(e.message || "Error al exportar");
            } finally {
                exportBtn.disabled = false;
                exportBtn.textContent = "Exportar por agotarse";
            }
        });
    }

    const sendReportBtn = document.getElementById("btn-send-report");
    if (sendReportBtn) {
        sendReportBtn.addEventListener("click", async () => {
            sendReportBtn.disabled = true;
            sendReportBtn.textContent = "Enviando...";
            try {
                await resendLatestReport();
                sendReportBtn.textContent = "Enviado";
                setTimeout(() => {
                    sendReportBtn.textContent = "Enviar Reporte";
                    sendReportBtn.disabled = false;
                }, 3000);
            } catch (e) {
                alert(e.message || "Error al enviar el reporte");
                sendReportBtn.textContent = "Enviar Reporte";
                sendReportBtn.disabled = false;
            }
        });
    }

    const prefill = sessionStorage.getItem("inventory_search");
    if (prefill) {
        searchInput.value = prefill;
        sessionStorage.removeItem("inventory_search");
    }

    await loadLists();
    await loadInventory();
}
