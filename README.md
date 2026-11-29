# Lulo Boutique

Tienda de moda en Cartagena y panel para administrar artículos, inventario, ventas manuales y cuentas de socios. La aplicación usa Node.js, HTML, CSS, JavaScript y SQLite. Los precios se guardan como pesos colombianos enteros.

## Empezar

Necesitas Node.js 22.12 o posterior. Se recomienda usar una versión LTS.

```bash
cp .env.example .env
```

Edita `.env` y define `OWNER_EMAIL` y `OWNER_PASSWORD` con tus propios datos. Usa una contraseña única de al menos 12 caracteres. Para probar con cuatro prendas ilustrativas, configura `DEMO_CATALOG=1` antes de ejecutar el primer paso de configuración.

```bash
npm run setup
npm start
```

- Tienda en [127.0.0.1:3000](http://127.0.0.1:3000/).
- Panel en [127.0.0.1:3000/admin](http://127.0.0.1:3000/admin).
- Prueba de integración con `npm test`.

`npm run setup` crea la cuenta propietaria una sola vez. Después puedes retirar `OWNER_PASSWORD` de `.env`. El archivo de configuración local y la base de datos están excluidos de Git.

## Operar la tienda

1. En **Artículos**, crea una prenda con una foto, categoría, costo, precio, material y medidas. Puedes subir un JPEG, PNG o WebP de hasta 3 MB o usar una URL HTTPS. Para aplicar un descuento, ingresa un precio anterior superior al actual.
2. En **Inventario**, agrega las tallas y sus existencias. Registra el motivo de cada ajuste. El panel identifica las tallas agotadas y las que tienen dos unidades o menos.
3. En **Caja**, selecciona la prenda y talla, registra el precio efectivo, la cantidad y el medio de pago. La venta se guarda junto con la salida de inventario. La propietaria puede anular una venta y devolver las unidades. Los costos y precios quedan guardados con el valor del momento de la venta.
4. En **Cuentas y permisos**, crea una cuenta para cada socio. Puedes habilitar artículos, inventario, ventas y finanzas de forma independiente, cambiar la contraseña o desactivar la cuenta. Un socio con permiso de artículos y sin finanzas puede editar y archivar prendas. Los artículos nuevos de esa cuenta quedan en borrador hasta que una cuenta con ambos permisos guarde el costo y los publique.
5. En **Configuración**, completa los datos de pago manual, entrega, garantía, privacidad y términos de la boutique. Archiva los artículos de muestra y crea los reales con tus fotos y precios. Archivar retira la prenda del catálogo y conserva sus ventas y movimientos.

### Caja

**Utilidad bruta** = unidades × (precio efectivo unitario − costo unitario).

**Ganancia sobre costo** = utilidad bruta ÷ costo total. Para costos de cero, este porcentaje queda indefinido.

**Precio sugerido** = costo unitario × (1 + recargo objetivo), redondeado hacia arriba al peso siguiente. La calculadora también muestra el margen sobre el precio sugerido. La utilidad es bruta y considera el costo registrado de la prenda.

El carrito es una selección local. El botón **Finalizar compra** muestra las indicaciones de pago manual y permite copiar el resumen antes de contactar a la boutique por Instagram. La selección no reserva stock ni registra una venta. El equipo confirma el pedido y registra la venta desde Caja.

## Publicación

Para publicar la tienda, usa un servidor Node.js con HTTPS y almacenamiento persistente para `DATABASE_PATH`. Define `APP_ORIGIN` con el origen público exacto, por ejemplo `https://tienda.example.com`, y configura `HOST` y `PORT` según tu plataforma. Mantén una única instancia conectada a su volumen SQLite local. GitHub aloja el código fuente.

Antes de abrir la tienda al público, configura las condiciones comerciales y la información de pago del negocio. Guarda copias de seguridad automáticas de SQLite con su mecanismo de respaldo y prueba una restauración. Una vez validada la operación manual, el siguiente paso es integrar una pasarela y confirmar los pagos en el servidor antes de afectar el inventario.

## Imágenes

El banner y las cuatro fotos de muestra se generaron con la herramienta de imágenes integrada de Codex. El banner presenta a dos modelos con conjuntos de lino rosa y marfil en una escena editorial de Cartagena. El catálogo muestra un vestido rosa, un conjunto marfil, un top negro y un jean azul en estudio. Las imágenes están en `public/img`.
