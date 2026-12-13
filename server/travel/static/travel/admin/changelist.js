(() => {
  const table = document.getElementById("result_list");
  if (table?.tHead && table.tBodies.length) {
    // Keep Django's links, checkboxes and sorting controls in their original cells.
    // Without this enhancement the standard scrollable table still works.
    const columns = Array.from(table.tHead.rows[0].cells, (header) =>
      header.querySelector(".text")?.textContent.trim() || ""
    );
    for (const row of table.tBodies[0].rows) {
      if (row.cells.length !== columns.length) continue;
      for (const cell of row.cells) {
        if (columns[cell.cellIndex]) cell.dataset.column = columns[cell.cellIndex];
      }
    }
    table.classList.add("desk-records");
  }

  const filters = document.getElementById("changelist-filter");
  if (!filters) return;
  const list = filters.parentElement;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "desk-filter-toggle";
  button.setAttribute("aria-controls", filters.id);
  button.setAttribute("aria-expanded", "false");
  button.textContent = document.currentScript.hasAttribute("data-filtered") ? "Filters applied" : "Filters";
  button.addEventListener("click", () => {
    button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true"));
  });

  // Keep keyboard order consistent with the layout when rotating a tablet.
  const compact = window.matchMedia("(max-width: 1024px)");
  function placeFilters() {
    if (compact.matches) {
      list.prepend(button, filters);
    } else {
      button.remove();
      list.append(filters);
    }
  }
  placeFilters();
  compact.addEventListener("change", placeFilters);
})();
