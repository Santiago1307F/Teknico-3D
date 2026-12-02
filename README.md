# Teknico 3D

Aplicación web progresiva (PWA) para gestionar Teknico 3D: calcula costos, emite presupuestos en PDF y controla pedidos, cobros, gastos e inversiones. Está en español y los montos van en pesos argentinos.

## Qué incluye

- **Panel:** botón «Nuevo presupuesto», presupuestos pendientes y aceptados, total presupuestado del mes, pedidos en curso, saldo por cobrar, resultado del mes y próximas entregas.
- **Pedidos:** se crean desde un presupuesto aceptado (con seña opcional) o a mano. Cada pedido tiene estado (en cola, en producción, terminado, entregado o cancelado), fecha de entrega con aviso de atraso, cobros parciales, saldo pendiente, costo y ganancia estimada, y un botón para avisarle al cliente por WhatsApp.
- **Finanzas:** ingresos, gastos e inversiones con categorías. Los cobros de pedidos se suman solos como ingresos. Por mes muestra el resultado (ingresos − gastos), un gráfico de los últimos 6 meses y el desglose por categoría. También muestra el total invertido, el porcentaje de inversión recuperada y el total por cobrar.
- **Editor de presupuestos:** cliente, productos con foto, material, color, peso, tiempo de impresión y de trabajo manual. El costo se calcula en vivo (filamento, electricidad, desgaste, margen por fallas, mano de obra, otros gastos y ganancia). Todos los valores se pueden editar por producto, y hay opción de **precio manual**. También tiene descuento en % o en $ y guarda un borrador automático.
- **PDF profesional:** logo, número correlativo, fechas, cliente, tabla de productos, descuento, total destacado, tiempo de fabricación, validez y condiciones comerciales.
- **Envío:** descarga, hoja de compartir del iPhone (WhatsApp, Mail, Archivos), chat directo de WhatsApp con un resumen y correo electrónico.
- **Historial:** búsqueda, filtros por estado (pendiente, aceptado o rechazado), edición, duplicado y eliminación.
- **Materiales:** filamentos con precio por kg. Al elegir uno en un presupuesto se toma su precio.
- **Ajustes:** datos del negocio, logo, moneda, costos, margen, redondeo, validez, condiciones, numeración y copias de seguridad.

## Uso local (en la computadora)

Requiere Node.js 22.13 o superior.

```powershell
npm install
npm start
```

Abrí http://localhost:3000. Si no definís `APP_PASSWORD`, la app no pide contraseña; usalo así solo en tu computadora.

Para correr las pruebas automáticas (cálculos, PDF y API):

```powershell
npm test
```

## Publicarla para usarla desde el iPhone y otros dispositivos

Para instalarla en el iPhone y compartir los datos entre dispositivos, la app tiene que estar en un servidor con HTTPS. La opción más simple es **Railway**:

1. Subí esta carpeta a un repositorio de GitHub (privado).
2. En Railway creá un proyecto con **Deploy from GitHub repo**.
3. En el servicio, entrá a **Variables** y agregá:
   - `APP_PASSWORD` = una contraseña segura (es la que vas a usar para entrar).
   - `DATA_DIR` = `/data`
4. Agregá un **Volume** montado en `/data`. Sin el volumen, los datos se pierden en cada despliegue.
5. En **Settings → Networking**, generá un dominio público. Esa es la dirección de tu app.

El `Dockerfile` incluido también sirve para Render, Fly.io o cualquier VPS. En todos los casos, montá un disco persistente en `/data`.

## Instalar en el iPhone

1. Abrí la dirección de la app en **Safari**.
2. Tocá **Compartir** y después **Agregar a pantalla de inicio**.
3. Se abre a pantalla completa, como una app nativa. En la computadora, usala desde el navegador con la misma dirección y verás los mismos datos.

## Datos y seguridad

- La base de datos es SQLite (`DATA_DIR/presupuestos.db`), con escritura transaccional.
- Se guarda una **copia automática diaria** en `DATA_DIR/backups` (se conservan las últimas 14) y otra antes de cada restauración.
- Desde **Ajustes → Descargar copia de seguridad** podés bajar todo en un archivo `.json` y restaurarlo cuando quieras.
- El servidor vuelve a calcular y validar los totales al guardar, así que nunca se guardan cifras inconsistentes.
- Sin conexión, la app abre y muestra los últimos datos consultados. Para guardar cambios hace falta conexión.

## Cómo se calcula el precio (por unidad)

| Concepto | Fórmula |
|---|---|
| Material | gramos ÷ 1000 × precio por kg |
| Electricidad | consumo (W) ÷ 1000 × horas de impresión × $/kWh |
| Desgaste | horas de impresión × $/h de desgaste |
| Margen por fallas | % sobre (material + electricidad + desgaste) |
| Mano de obra | horas de trabajo manual × $/h |
| Otros gastos | monto fijo por unidad |
| **Costo** | suma de lo anterior |
| **Precio** | costo × (1 + ganancia %), redondeado hacia arriba según Ajustes |

Con el precio manual activado se usa ese valor, y la app muestra la ganancia real (y te avisa si queda por debajo del costo).

## Envío por WhatsApp y correo

- **iPhone:** «Enviar el PDF» abre la hoja de compartir del sistema con el archivo adjunto. Elegís WhatsApp (o Mail) y el contacto.
- **Computadora:** los navegadores de escritorio en general no pueden adjuntar archivos a WhatsApp o al correo. La app descarga el PDF y abre el chat de WhatsApp (o el correo) con el resumen ya escrito, y vos adjuntás el archivo.
