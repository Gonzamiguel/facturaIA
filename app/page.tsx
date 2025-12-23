"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import {
  Download,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UploadCloud,
} from "lucide-react";
import * as XLSX from "xlsx";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

type ItemDetalle = {
  descripcion: string;
  cantidad: number;
  precio: number;
};

type InvoiceData = {
  fecha: string;
  proveedor: string;
  cuit: string;
  numero_factura: string;
  monto_total: number;
  moneda: string;
  items_detalle: ItemDetalle[];
};

type InvoiceRow = {
  id: string;
  fileName: string;
  file?: File;
  status: "pendiente" | "procesando" | "completado" | "error";
  data: InvoiceData;
  error?: string;
  editing: boolean;
};

type GeminiItem = {
  descripcion?: string;
  cantidad?: number | string;
  precio?: number | string;
};

type GeminiPayload = {
  fecha?: string;
  proveedor?: string;
  cuit?: string;
  numero_factura?: string;
  monto_total?: number | string;
  moneda?: string;
  items_detalle?: GeminiItem[];
};

const emptyInvoice: InvoiceData = {
  fecha: "",
  proveedor: "",
  cuit: "",
  numero_factura: "",
  monto_total: 0,
  moneda: "",
  items_detalle: [],
};

const RATE_LIMIT_DELAY_MS = 800;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const buildId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const normalizeData = (payload: GeminiPayload = {}): InvoiceData => ({
  fecha: payload.fecha ?? "",
  proveedor: payload.proveedor ?? "",
  cuit: payload.cuit ?? "",
  numero_factura: payload.numero_factura ?? "",
  monto_total: Number(payload.monto_total ?? 0),
  moneda: payload.moneda ?? "",
  items_detalle: Array.isArray(payload.items_detalle)
    ? payload.items_detalle.map((item) => ({
        descripcion: item.descripcion ?? "",
        cantidad: Number(item.cantidad ?? 0),
        precio: Number(item.precio ?? 0),
      }))
    : [],
});

const statusCopy: Record<InvoiceRow["status"], string> = {
  pendiente: "Pendiente",
  procesando: "Procesando",
  completado: "Completado",
  error: "Error",
};

const statusClass: Record<InvoiceRow["status"], string> = {
  pendiente: "border-amber-200 bg-amber-50 text-amber-700",
  procesando: "border-blue-200 bg-blue-50 text-blue-700",
  completado: "border-emerald-200 bg-emerald-50 text-emerald-700",
  error: "border-rose-200 bg-rose-50 text-rose-700",
};

export default function Home() {
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [processing, setProcessing] = useState(false);
  const queueRef = useRef<InvoiceRow[]>([]);
  const processingRef = useRef(false);

  const startQueue = useCallback(async () => {
    if (processingRef.current) return;
    if (!queueRef.current.length) return;

    processingRef.current = true;
    setProcessing(true);

    while (queueRef.current.length) {
      const current = queueRef.current.shift();
      if (!current) break;

      setRows((prev) =>
        prev.map((row) =>
          row.id === current.id
            ? { ...row, status: "procesando", error: undefined }
            : row,
        ),
      );

      if (!current.file) {
        setRows((prev) =>
          prev.map((row) =>
            row.id === current.id
              ? { ...row, status: "error", error: "Archivo no encontrado" }
              : row,
          ),
        );
        continue;
      }

      try {
        const formData = new FormData();
        formData.append("file", current.file);

        const response = await fetch("/api/process", {
          method: "POST",
          body: formData,
        });

        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload?.error || "Error al procesar el archivo");
        }

        const data = normalizeData(payload.data);

        setRows((prev) =>
          prev.map((row) =>
            row.id === current.id
              ? { ...row, status: "completado", data, editing: false }
              : row,
          ),
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "No se pudo procesar";
        setRows((prev) =>
          prev.map((row) =>
            row.id === current.id
              ? { ...row, status: "error", error: message }
              : row,
          ),
        );
      }

      await wait(RATE_LIMIT_DELAY_MS);
    }

    processingRef.current = false;
    setProcessing(false);
  }, []);

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      if (!acceptedFiles.length) return;

      const entries: InvoiceRow[] = acceptedFiles.map((file) => ({
        id: buildId(),
        fileName: file.name,
        file,
        status: "pendiente",
        data: { ...emptyInvoice },
        editing: false,
      }));

      queueRef.current = [...queueRef.current, ...entries];
      setRows((prev) => [...prev, ...entries]);
      startQueue();
    },
    [startQueue],
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: { "application/pdf": [".pdf"] },
    maxFiles: 20,
    noClick: true,
    multiple: true,
  });

  const completedRows = useMemo(
    () => rows.filter((row) => row.status === "completado"),
    [rows],
  );

  const handleFieldChange = (
    id: string,
    field: keyof InvoiceData,
    value: string,
  ) => {
    setRows((prev) =>
      prev.map((row) =>
        row.id === id
          ? {
              ...row,
              data: {
                ...row.data,
                [field]:
                  field === "monto_total" ? Number(value) || 0 : value,
              },
            }
          : row,
      ),
    );
  };

  const handleItemChange = (
    rowId: string,
    index: number,
    field: keyof ItemDetalle,
    value: string,
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const items = row.data.items_detalle.map((item, idx) =>
          idx === index
            ? {
                ...item,
                [field]:
                  field === "cantidad" || field === "precio"
                    ? Number(value) || 0
                    : value,
              }
            : item,
        );
        return { ...row, data: { ...row.data, items_detalle: items } };
      }),
    );
  };

  const addItem = (rowId: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? {
              ...row,
              data: {
                ...row.data,
                items_detalle: [
                  ...row.data.items_detalle,
                  { descripcion: "", cantidad: 1, precio: 0 },
                ],
              },
            }
          : row,
      ),
    );
  };

  const removeItem = (rowId: string, index: number) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const items = row.data.items_detalle.filter((_, idx) => idx !== index);
        return { ...row, data: { ...row.data, items_detalle: items } };
      }),
    );
  };

  const toggleEdit = (rowId: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.id === rowId ? { ...row, editing: !row.editing } : row,
      ),
    );
  };

  const handleRemoveRow = (rowId: string) => {
    queueRef.current = queueRef.current.filter((row) => row.id !== rowId);
    setRows((prev) => prev.filter((row) => row.id !== rowId));
  };

  const retryErrors = () => {
    const errors = rows.filter((row) => row.status === "error" && row.file);
    if (!errors.length) return;

    queueRef.current = [
      ...queueRef.current,
      ...errors.map((row) => ({ ...row, status: "pendiente" as const })),
    ];
    setRows((prev) =>
      prev.map((row) =>
        row.status === "error" ? { ...row, status: "pendiente" } : row,
      ),
    );
    startQueue();
  };

  const clearAll = () => {
    queueRef.current = [];
    setRows([]);
  };

  const exportToExcel = () => {
    if (!completedRows.length) return;

    const flatRows = completedRows.flatMap((row) => {
      const items = row.data.items_detalle;
      if (!items.length) {
        return [
          {
            archivo: row.fileName,
            fecha: row.data.fecha,
            proveedor: row.data.proveedor,
            cuit: row.data.cuit,
            numero_factura: row.data.numero_factura,
            monto_total: row.data.monto_total,
            moneda: row.data.moneda,
            item_descripcion: "",
            item_cantidad: "",
            item_precio: "",
          },
        ];
      }

      return items.map((item) => ({
        archivo: row.fileName,
        fecha: row.data.fecha,
        proveedor: row.data.proveedor,
        cuit: row.data.cuit,
        numero_factura: row.data.numero_factura,
        monto_total: row.data.monto_total,
        moneda: row.data.moneda,
        item_descripcion: item.descripcion,
        item_cantidad: item.cantidad,
        item_precio: item.precio,
      }));
    });

    const worksheet = XLSX.utils.json_to_sheet(flatRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Facturas");
    XLSX.writeFile(workbook, "facturas.xlsx");
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-zinc-50 via-white to-white text-zinc-900">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-900 text-white shadow-sm">
              <FileText size={22} />
            </div>
            <div>
              <h1 className="text-xl font-semibold leading-tight">FacturaIA</h1>
              <p className="text-sm text-zinc-500">
                Gemini 1.5 Flash · extracción de facturas y órdenes de pago.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={retryErrors}
              disabled={!rows.some((row) => row.status === "error")}
            >
              Reintentar errores
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportToExcel}
              disabled={!completedRows.length}
            >
              <Download size={16} />
              Exportar Excel
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <section className="grid gap-4 md:grid-cols-3">
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle>Sube tus PDFs</CardTitle>
              <CardDescription>
                Arrastra facturas u órdenes de pago. Los archivos se procesan en cola con un
                retardo corto para respetar los límites de la API de Google.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div
                {...getRootProps()}
                className={cn(
                  "relative flex min-h-[200px] cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-zinc-200 bg-zinc-50 px-4 text-center transition hover:border-zinc-300 hover:bg-zinc-100",
                  isDragActive && "border-zinc-400 bg-zinc-100",
                )}
              >
                <input {...getInputProps()} />
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white shadow-sm">
                  <UploadCloud className="text-zinc-700" size={26} />
                </div>
                <div className="space-y-1">
                  <p className="text-base font-semibold">
                    {isDragActive
                      ? "Suelta los PDFs aquí"
                      : "Arrastra y suelta tus PDFs o selecciónalos"}
                  </p>
                  <p className="text-sm text-zinc-500">
                    Soporta carga múltiple. Se admiten únicamente archivos PDF.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button onClick={open} type="button">
                    Seleccionar archivos
                  </Button>
                  <Button
                    variant="secondary"
                    type="button"
                    disabled={processing || !queueRef.current.length}
                    onClick={startQueue}
                  >
                    {processing && <Loader2 className="animate-spin" size={16} />}
                    {processing ? "Procesando cola" : "Procesar pendientes"}
                  </Button>
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={!rows.length}
                    onClick={clearAll}
                  >
                    Limpiar todo
                  </Button>
                </div>
                <p className="text-xs text-zinc-500">
                  Retardo entre peticiones: {RATE_LIMIT_DELAY_MS} ms. Asegúrate de configurar
                  la variable de entorno GOOGLE_API_KEY en el servidor.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tips rápidos</CardTitle>
              <CardDescription>
                Buenas prácticas para mejorar la extracción con Gemini 1.5 Flash.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-zinc-600">
              <ul className="list-disc space-y-2 pl-5">
                <li>Gemini se llama con <code>response_mime_type: application/json</code> para respuestas limpias.</li>
                <li>Los PDFs se envían en base64 vía <code>FormData</code> al endpoint <code>/api/process</code>.</li>
                <li>La cola añade una pausa automática para respetar los límites de ratio.</li>
                <li>Corrige datos manualmente con “Editar dato” antes de exportar a Excel.</li>
                <li>El JSON devuelto incluye <code>items_detalle</code> con descripción, cantidad y precio.</li>
              </ul>
            </CardContent>
          </Card>
        </section>

        <section className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Resultados en tiempo real</h2>
              <p className="text-sm text-zinc-500">
                Edita, elimina o exporta los datos procesados por la IA.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={retryErrors}
                disabled={!rows.some((row) => row.status === "error")}
              >
                Reintentar errores
              </Button>
              <Button
                size="sm"
                onClick={exportToExcel}
                disabled={!completedRows.length}
              >
                <Download size={16} />
                Exportar Excel
              </Button>
            </div>
          </div>

          {!rows.length ? (
            <div className="rounded-xl border border-dashed border-zinc-200 bg-white px-6 py-10 text-center text-sm text-zinc-500 shadow-sm">
              Aún no hay archivos. Sube un PDF para ver los datos extraídos.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-48">Archivo</TableHead>
                  <TableHead className="w-28">Estado</TableHead>
                  <TableHead>Datos principales</TableHead>
                  <TableHead className="min-w-[240px]">Ítems detalle</TableHead>
                  <TableHead className="w-40 text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <div className="font-medium">{row.fileName}</div>
                      <p className="text-xs text-zinc-500">
                        {row.error ? row.error : "PDF listo para revisión"}
                      </p>
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium",
                          statusClass[row.status],
                        )}
                      >
                        {row.status === "procesando" && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        {statusCopy[row.status]}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="text-xs text-zinc-500">
                          Fecha
                          <Input
                            className="mt-1"
                            value={row.data.fecha}
                            onChange={(e) =>
                              handleFieldChange(row.id, "fecha", e.target.value)
                            }
                            disabled={!row.editing}
                            placeholder="2025-01-31"
                          />
                        </label>
                        <label className="text-xs text-zinc-500">
                          Proveedor
                          <Input
                            className="mt-1"
                            value={row.data.proveedor}
                            onChange={(e) =>
                              handleFieldChange(row.id, "proveedor", e.target.value)
                            }
                            disabled={!row.editing}
                            placeholder="Proveedor S.A."
                          />
                        </label>
                        <label className="text-xs text-zinc-500">
                          CUIT
                          <Input
                            className="mt-1"
                            value={row.data.cuit}
                            onChange={(e) =>
                              handleFieldChange(row.id, "cuit", e.target.value)
                            }
                            disabled={!row.editing}
                            placeholder="30-12345678-9"
                          />
                        </label>
                        <label className="text-xs text-zinc-500">
                          Nº factura
                          <Input
                            className="mt-1"
                            value={row.data.numero_factura}
                            onChange={(e) =>
                              handleFieldChange(
                                row.id,
                                "numero_factura",
                                e.target.value,
                              )
                            }
                            disabled={!row.editing}
                            placeholder="0001-00001234"
                          />
                        </label>
                        <label className="text-xs text-zinc-500">
                          Monto total
                          <Input
                            className="mt-1"
                            type="number"
                            value={row.data.monto_total}
                            onChange={(e) =>
                              handleFieldChange(
                                row.id,
                                "monto_total",
                                e.target.value,
                              )
                            }
                            disabled={!row.editing}
                            placeholder="0.00"
                          />
                        </label>
                        <label className="text-xs text-zinc-500">
                          Moneda
                          <Input
                            className="mt-1"
                            value={row.data.moneda}
                            onChange={(e) =>
                              handleFieldChange(row.id, "moneda", e.target.value)
                            }
                            disabled={!row.editing}
                            placeholder="ARS / USD / EUR"
                          />
                        </label>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-2">
                        {row.data.items_detalle.length === 0 && (
                          <p className="text-sm text-zinc-500">Sin ítems</p>
                        )}
                        {row.data.items_detalle.map((item, index) => (
                          <div
                            key={`${row.id}-item-${index}`}
                            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 shadow-sm"
                          >
                            {row.editing ? (
                              <div className="grid gap-2 sm:grid-cols-3">
                                <Input
                                  value={item.descripcion}
                                  onChange={(e) =>
                                    handleItemChange(
                                      row.id,
                                      index,
                                      "descripcion",
                                      e.target.value,
                                    )
                                  }
                                  placeholder="Descripción"
                                />
                                <Input
                                  type="number"
                                  value={item.cantidad}
                                  onChange={(e) =>
                                    handleItemChange(
                                      row.id,
                                      index,
                                      "cantidad",
                                      e.target.value,
                                    )
                                  }
                                  placeholder="Cantidad"
                                />
                                <div className="flex items-center gap-2">
                                  <Input
                                    type="number"
                                    value={item.precio}
                                    onChange={(e) =>
                                      handleItemChange(
                                        row.id,
                                        index,
                                        "precio",
                                        e.target.value,
                                      )
                                    }
                                    placeholder="Precio"
                                  />
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    type="button"
                                    onClick={() => removeItem(row.id, index)}
                                  >
                                    <Trash2 size={16} />
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="text-sm text-zinc-700">
                                <div className="font-medium">{item.descripcion}</div>
                                <div className="text-zinc-500">
                                  Cant: {item.cantidad} · Precio: {item.precio}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}

                        {row.editing && (
                          <Button
                            variant="secondary"
                            size="sm"
                            type="button"
                            className="w-full"
                            onClick={() => addItem(row.id)}
                          >
                            <Plus size={16} />
                            Agregar ítem
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-col items-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          onClick={() => toggleEdit(row.id)}
                          disabled={row.status === "procesando"}
                        >
                          <Pencil size={14} />
                          {row.editing ? "Guardar cambios" : "Editar dato"}
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          type="button"
                          onClick={() => handleRemoveRow(row.id)}
                          disabled={row.status === "procesando"}
                        >
                          <Trash2 size={14} />
                          Eliminar fila
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      </main>
    </div>
  );
}
