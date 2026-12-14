# Changelog

## 1.18.23 — Filtro independiente de recibidos y enviados (2026-12-14, desarrollo)

- El listado de autores filtra los correos recibidos. Por defecto se incluyen todos los correos enviados del ámbito de aulas, incluso si todos sus destinatarios están excluidos.
- Control independiente de enviados: todos, al menos un destinatario seleccionado o exclusivamente destinatarios seleccionados. Se mantiene el modo de solo recibidos, solo enviados y pares con respuesta vinculada.
- El contador y la confirmación distinguen recibidos y enviados candidatos. Los mensajes fuera del alcance elegido son exclusiones deliberadas, no errores de exportación.
- Los enlaces entre mensajes no incorporan recibidos de autores excluidos. Los propios enviados conservan sus destinatarios y texto original, incluyendo citas.
- Se conservan las tres pestañas, HTML/PDF y límites de imágenes de 1.18.22. No cambia la lectura ni el envío.
- Validación sintáctica y 18 comprobaciones de selección, exclusión y vínculos. Pendiente nueva prueba real en Moodle.

## 1.18.22 — Organización del módulo de correo y selección por personas (2026-12-14, desarrollo)

- Conserva los controles y listado de la vista estable de gestión de correo (1.18.18) en una pestaña independiente.
- Añade pestañas Exportar evidencias y Correo BCC; elimina el acceso independiente BCC del panel principal y reutiliza su flujo original de preparación de borrador y envío manual.
- Evidencias: lista de interlocutores únicos por ID Moodle, con nombre, número de recibidos y enviados y número de aulas; no infiere roles.
- Selección masiva de todas las personas del ámbito o de las visibles por búsqueda; exclusión individual y filtro de solo seleccionados. La selección por ID se mantiene al cambiar de pestaña, buscar y actualizar dentro del módulo.
- Alcance de aula independiente de la gestión de correos. Exportación de recibidos de las personas seleccionadas y propios enviados a ellas, según el modo elegido.
- Los enviados con destinatarios mixtos (seleccionados y excluidos) se omiten por defecto; opción explícita para incluirlos. Los vínculos no incorporan mensajes fuera del conjunto autorizado.
- Se mantienen HTML/PDF e imágenes de hasta 64 MiB por archivo (32 MiB por defecto, 256 MiB totales).
- Validación sintáctica y 14 comprobaciones de agrupación, deduplicación, selección y exclusiones; pendiente prueba de interfaz y exportación real en Moodle.

## 1.18.21 — Reconstrucción de evidencias de correo (2026-12-14, desarrollo)

- Reconstruye los requisitos documentados de 1.18.19 y 1.18.20 sobre la base estable 1.18.18; sus fuentes originales no estaban disponibles.
- Centralizador de correo: selección individual, por página o filtro, independiente de la selección para marcar como leído; permanece al cambiar página, filtro y actualizar dentro del centralizador.
- Filtro por autor y opción de incluir mensajes enviados al autor seleccionado, según la bandeja.
- Exportación por alcance (todos los cargados, filtrados o seleccionados) y modo (recibidos, enviados, ambos con vínculos o recibidos con respuesta vinculada).
- HTML local autocontenido con estructura del mensaje saneada, metadatos, adjuntos enlazados, referencias, enlaces entre mensajes y advertencias de recuperación parcial; impresión/PDF mediante el navegador.
- Imágenes PNG, JPEG, GIF y WebP en Base64 sin recomprimir; límite configurable de 8, 32 (predeterminado) o 64 MiB por imagen, 256 MiB en conjunto. Prioriza enlaces de imagen original y variantes de mayor resolución cuando están disponibles; solo descarga imágenes accesibles de la misma instalación Moodle o datos embebidos.
- Operación de exportación explícita de solo lectura (sin llamadas de envío ni cambio de estado); no incluye recursos remotos automáticamente al abrir el HTML.
- Los enlaces de actualización de esta edición apuntan a development. main permanece en 1.18.18. Pendiente de validación real en el campus y de impresión con lotes grandes.

## 1.18.18 — Versión estable consolidada (2026-12-12)

Promoción de la rama de desarrollo a `main`, tras validación de uso por el autor. Se mantiene la rama de desarrollo para cambios futuros.

- Configuración centralizada de aulas y escaneo de foros y tareas; selección por aula.
- Respuesta directa en foros, con editor completo disponible.
- Centralizador de correo de varias aulas: paginación, búsqueda, filtros, lectura, selección múltiple, respuesta y verificación en Enviados sin reiniciar la vista.
- Centralizador de calificaciones con apertura directa y configuración de actividades dentro de la misma pestaña.
- Importación de rúbricas desde CSV y Google Sheets por encabezado; selector de evaluaciones múltiples del mismo estudiante.
- Descargas masivas en carpeta autorizada, omitiendo nombres coincidentes no vacíos; alternativa de descarga tradicional.
- Memoria persistente de observaciones SAI por escenario y diagnóstico de errores de inicio.
- Los enlaces de actualización de la edición estable apuntan a main. Si el repositorio es privado, la descarga requiere autorización y puede ser necesaria la instalación manual.
- Se conserva el exportador de Teams y el historial de ambas ramas.

## 1.17.2 - Mensajería masiva estable sin carga local de archivos

- Se retira del flujo **Redactar mensaje** la carga local de imágenes y archivos adjuntos.
- El modo redactado queda orientado a texto y enlaces.
- Se conserva **Mensaje maestro** como vía estable para replicar publicaciones con imágenes ya alojadas en Moodle.
- Los mensajes maestros con archivos adjuntos se detectan y bloquean antes de iniciar una campaña, evitando publicaciones incompletas.
- Se mantienen sin cambios la consulta de adjuntos existentes, las descargas de entregas y otras funciones no relacionadas con el editor masivo.

## 1.17.1 - Simplificación de imágenes en mensaje masivo

- Se oculta la carga local de imágenes en **Redactar mensaje**.
- Se recomienda **Mensaje maestro** para publicaciones con imágenes incrustadas.
- No se modifican las funciones de imágenes utilizadas por otros flujos.

## 1.17.0 - Separación multiusuario y SAI editable

- Configuración, borradores, preferencias e historial local de campañas separados por usuario Moodle.
- Migración conservadora de los datos locales existentes al primer usuario identificado en el navegador.
- Textos predeterminados de SAI generalizados, sin quedar ligados a un curso específico.
- Observación SAI editable antes de aplicar el prellenado.
- Ajuste de la plantilla de retroalimentación para evitar dependencias específicas de una escuela o imagen externa.
- Se mantiene la autoría del proyecto sin utilizar el nombre del autor como identidad operativa del tutor.

## 1.16.14 - Dos modos de mensaje masivo

- Separación visual mediante pestañas: **Redactar mensaje** y **Mensaje maestro**.
- Unificación de controles de prueba, alcance y campaña.
- Mensaje maestro carga una publicación existente mediante su enlace permanente y conserva su HTML e imágenes incrustadas.

## 1.16.13 - Mensaje maestro

- Lectura de una publicación de foro a partir de su enlace permanente.
- Vista previa del contenido recuperado.
- Réplica controlada en otros grupos.
- Omisión automática de la discusión de origen.
- Verificación posterior para reducir duplicados.

## 1.10.0 - 2026-09-18

### Cambios principales

- Cambio de nombre a **Moodle Forum Toolkit - Gestor y Consolidador de Foros**.
- Eliminación de referencias institucionales explícitas del nombre y de la lógica principal.
- Metadatos de autoría: Juan Pablo Moreno Ortiz.
- Licencia MIT y nota de donaciones voluntarias a la Llave `@moreno3666`.
- Activación genérica en rutas estándar de foros Moodle.
- Configuración multi-aula por instalación Moodle.
- Respuesta directa disponible tanto en Vista lista como en Conversaciones.
- Soporte para insertar imágenes PNG, JPG/JPEG, GIF y WebP.
- Carga de imágenes mediante el editor TinyMCE y el repositorio de borradores de Moodle cuando la instalación lo permite.
- Imágenes disponibles también en mensajes masivos.
- Conservación de adjuntos, control de 48 horas, ordenamiento por antigüedad y exportación CSV.
- Se mantiene la detección de duplicados y los tres niveles de seguridad del envío masivo.

## 1.9.1

- Fecha legible y cálculo de antigüedad.
- Indicadores de menos de 24 h, 24-48 h y más de 48 h.
- Ordenamiento de pendientes por antigüedad.

## 1.9.0

- Configuración dinámica multi-aula.
- Soporte para foros con grupos separados o grupo único.
- Modos de seguridad configurables para mensajes masivos.


## 1.16.5 - Campañas por correo interno y vista previa de destinatarios

- Separación de canales **Enviar a foros** y **Enviar por correo interno (CCO)**.
- Soporte para campañas exclusivamente por correo interno.
- Nuevo botón **Revisar destinatarios**.
- Vista previa por aula con grupos consultados, cantidad y nombres de estudiantes.
- Los destinatarios se obtienen desde los usuarios matriculados en Moodle; no se requieren direcciones escritas manualmente.
- Validación explícita del rol Estudiante antes de enviar.
- Bloqueo seguro si no puede identificarse el rol de estudiante.
- Se mantienen imágenes embebidas y archivos adjuntos en el correo interno.



## 1.16.4 - Grupo único y plantilla resumida de criterios

- Resolución del ID real de curso antes de asociar grupos a una actividad.
- Inclusión explícita de aulas sin selector de grupos como **Grupo único (group=0)**.
- Diagnóstico del número de grupos provenientes de Foros y de unidades de grupo único.
- Corrección de la detección calificado/no calificado cuando Moodle muestra una nota numérica pese a que el estado sea Sin calificar.
- Nueva **Plantilla resumida de criterios** con nota y observación por criterio.
- Aplicación de la plantilla sobre la guía/rúbrica nativa sin guardado automático.
- Compatibilidad con guías de evaluación numéricas y rúbricas por niveles.
- Separación visual entre evaluación normal por criterios y el flujo **No entrega: 0 + retroalimentación**.



## 1.16.3 - Filtros locales y estado calificado/no calificado

- El barrido de Moodle se ejecuta únicamente con el botón **Actualizar**.
- Cambiar filtros ya no vuelve a recorrer aulas, actividades ni grupos.
- Filtro independiente de estado de entrega: todos, no entregados y entregados.
- Filtro independiente de estado de calificación: todos, no calificados y calificados.
- Los no entregados pueden filtrarse adicionalmente por calificados/no calificados.
- Resumen con conteos separados de no calificados y calificados.
- El nombre del aula se toma prioritariamente de la configuración de Foros para evitar nombres erróneos como `English (en)`.
- Los datos permanecen en memoria durante la sesión del panel; **Actualizar** vuelve a sincronizarlos con Moodle.



## 1.16.2 - Barrido completo de grupos y corrección de Todos los estados

- Los grupos de calificación se obtienen prioritariamente desde los foros configurados de la misma aula, donde el Toolkit ya dispone de una detección estable de grupos.
- Asociación de grupos y actividades mediante el ID del curso.
- Fallback a la detección desde `action=grading` cuando no existen grupos recuperables desde Foros.
- Corrección de **Todos los estados**: se usa `status=` para restablecer realmente el filtro de Moodle.
- Se evita que una preferencia anterior de Moodle deje inadvertidamente activo Entregados/No entregados.
- El resumen muestra estudiantes únicos y cuántos grupos se obtuvieron desde Foros.



## 1.16.1 - Corrección de grupos y detección de segunda aula

- La consulta global de calificaciones fuerza `group=0` para evitar reutilizar el último grupo activo guardado por Moodle.
- Detección reforzada del selector nativo de grupos.
- Indicador de aulas con actividades configuradas frente a aulas/foros activos.
- Botón **Buscar tareas en aulas configuradas** para localizar actividades de las demás aulas desde la configuración existente de Foros.
- Corrección del nombre de aula para no confundir enlaces de idioma como `English (en)` con el curso.
- Se mantiene el barrido de todas las actividades activas, grupos y páginas de estudiantes.



## 1.16.0 - Calificaciones centralizadas por aula y grupo

- El panel de Calificaciones recorre todas las actividades activas configuradas, no solo la tarea desde la que se abrió.
- Detección y recorrido de todos los grupos disponibles en cada actividad.
- Recorrido de todas las páginas de estudiantes de cada grupo.
- Contexto Aula · Actividad · Grupo añadido a cada registro.
- Filtros independientes por aula, actividad, grupo y estado.
- Resumen con número de aulas, actividades, grupos y estados de calificación.
- Conservación del nombre del curso/aula en el registro de actividades.
- El calificador individual mantiene el parámetro de grupo al abrirse desde la vista central.
- Los errores de una actividad o grupo no interrumpen el resto de la consolidación.



## 1.15.0 - Accesos de calificación y documentos adjuntos

- Botón **Calificaciones** desde cursos, foros y páginas normales de tareas.
- Registro independiente de actividades de calificación por instalación Moodle.
- Detección de tareas visibles desde la página principal del curso y alta con un clic.
- Registro automático de una actividad al visitar sus vistas `action=grading` o `action=grader`.
- Acceso directo a la vista de calificaciones configurada.
- Selector **Adjuntar archivo** en editores de respuesta y mensaje masivo.
- Carga de documentos mediante el filemanager nativo de Moodle en publicaciones de foro.
- Los documentos se adjuntan también al correo interno cuando se utiliza el canal CCO.
- Verificación de adjuntos en publicaciones de foro y firma anti-duplicados sensible a documentos.
- Se respetan los límites y restricciones de archivos establecidos por Moodle.



## 1.14.0 - Panel central de calificaciones

- Panel de calificaciones inspirado en la vista de Conversaciones, disponible desde `action=grading`.
- Filtros: todos, no entregados, entregados, pendientes de calificar y calificados.
- Consolidación de las páginas de la tabla Moodle para el filtro seleccionado.
- Lista lateral de estudiantes con estado de entrega y nota.
- Calificador nativo de Moodle embebido en el lado derecho para editar la rúbrica desde la misma vista.
- Acción destacada **Calificar / aplicar 0** para estudiantes sin entrega.
- El asistente permite guardar al estudiante actual o guardar y avanzar al siguiente.
- Nombre del tutor editable con valor inicial tomado del perfil Moodle y opción **Usar perfil**.
- La firma de la retroalimentación muestra el nombre elegido y la función Tutor.
- Se mantiene la confirmación individual antes de guardar un 0; no se habilita calificación masiva automática.


## 1.13.1 - Nombre del tutor en la retroalimentación

- Detección inicial del nombre desde el perfil Moodle.
- Campo editable y persistente para la firma.
- Botón **Usar perfil** para recuperar el nombre mostrado por Moodle.



## 1.13.0 - Asistente de calificación en tareas

- Activación en páginas `/mod/assign/view.php?action=grader`.
- Panel plegado por defecto para preparar 0 puntos y retroalimentación institucional.
- Compatibilidad con campos de rúbrica `advancedgrading-criteria-...-score` y detección alternativa de calificación directa.
- Observación configurable en criterios y bloque opcional de oportunidad de recuperación con fecha editable.
- Botón para preparar sin guardar y botón separado para confirmar y guardar/mostrar siguiente.
- Confirmación explícita obligatoria para cada estudiante.
- No se integra el ciclo automático sin supervisión incluido en el script original.



## 1.12.1 - Pestaña Correos y figuras en correo interno

- Nueva pestaña **Correos** dentro de la ventana de resultados, junto a Vista lista y Conversaciones.
- La revisión del correo deja de ser periódica; solo se ejecuta cuando el tutor pulsa **Actualizar** desde la vista de Correos o utiliza la actualización manual del panel.
- Resumen por aula de mensajes recibidos pendientes y contestados, con estado leído/no leído y acceso al mensaje.
- La detección de respuesta utiliza las referencias que el complemento `local_mail` conserva en los mensajes enviados.
- Las imágenes del editor de mensajes masivos se insertan también dentro del correo interno mediante TinyMCE y el área de borradores de Moodle.
- El registro anti-duplicados del correo incluye ahora la firma de las imágenes.



## 1.12.0 - Correo interno de Moodle

- Monitor periódico de la bandeja de entrada mientras se trabaja en páginas de curso o foro.
- Indicador de no leídos en el panel desplegado y en la barra compacta.
- Acceso rápido a los asuntos no leídos más recientes.
- Opción para reutilizar el mensaje del editor en el correo interno del curso con asunto independiente.
- Agrupación de destinatarios por curso a partir de los grupos seleccionados y uso de destinatarios privados.
- Registro local para evitar repeticiones y bloquear reintentos cuando el resultado no puede verificarse.
- Los hipervínculos se conservan; las imágenes del editor todavía no se adjuntan al correo interno.
- Sin integración Gmail en esta versión.



## 1.11.5 - Activación dentro del curso y panel oculto por defecto

- Se elimina la activación del userscript en `/campus/miscursos.php` y en `/my/`; el gestor solo aparece en páginas principales de cursos y foros Moodle.
- El panel comienza plegado de forma predeterminada, incluso para quienes utilizaron la versión de prueba anterior. Después recuerda la preferencia del tutor.
- Donaciones voluntarias en una única línea, inmediatamente debajo de los botones del panel desplegado; el mismo texto breve aparece en el pie de Conversaciones.
- Se retiran los componentes de la interfaz del portal que ya no se utilizan.
- Se mantienen la consolidación exclusivamente manual y la actualización localizada de las respuestas directas.



## 1.11.4 - Panel desplegable y apoyo voluntario visible

- El panel flotante en Moodle y «Mis cursos» se puede plegar a una barra compacta y volver a desplegar con un botón accesible.
- Se conserva la preferencia de panel plegado o desplegado en Tampermonkey, de forma independiente para ambos puntos de entrada.
- Los paneles expandidos usan altura máxima y desplazamiento interno para no obstaculizar el contenido de la página.
- La Llave de donaciones voluntarias aparece en el panel principal sin abrir «Acerca de», también desde «Mis cursos».
- La Vista Conversaciones incorpora un pie compacto visible con el mensaje de apoyo voluntario y la Llave.
- El análisis de foros continúa siendo exclusivamente manual.



## 1.11.3 - Respuesta directa sin perder el contexto de revisión

- Se elimina la reconstrucción completa de las vistas después de publicar una respuesta directa verificada.
- En Conversaciones, se actualiza únicamente la tarjeta del estudiante y se inserta la nueva respuesta en su rama.
- Se conservan la posición de desplazamiento, los filtros y el estado abierto de aulas, grupos y discusiones.
- Se actualizan de forma localizada los contadores de pendientes por grupo y aula.
- En Vista lista, se actualiza la fila atendida y se muestra la respuesta del tutor justo debajo sin rehacer la tabla.
- El botón Actualizar sigue permitiendo una nueva consolidación completa cuando el usuario la solicita.



## 1.11.2 - Análisis manual y control explícito

- No se inicia el análisis al entrar a un foro o curso; solo comienza al pulsar **Consolidar foros activos**.
- Desde «Mis cursos», el botón **Abrir Moodle sin analizar** abre el primer foro activo de la instalación correspondiente sin iniciar la consolidación.
- Se eliminaron los mecanismos de autoejecución y las solicitudes de análisis pendientes creadas desde el portal.
- Actualización del README y manual para explicar el flujo de inspección previa.



## 1.11.1 - Panel desde páginas de curso

- Activación del panel en las URLs generales de Moodle `/course/view.php*`, incluidas instalaciones alojadas bajo subdirectorios.
- Permite iniciar la consolidación de todos los foros activos de la instalación directamente desde cualquier curso con sesión autenticada, sin entrar en cada foro.
- Aclara que el acceso desde el curso no sustituye el inicio de sesión institucional ni permite consultar automáticamente foros de otro dominio.
- URLs de actualización de la versión de prueba vinculadas a la rama correspondiente, para evitar que Tampermonkey reciba inadvertidamente una versión anterior de `main`.



## 1.11.0 - Panel de acceso desde «Mis cursos»

- Muestra Moodle Forum Toolkit en páginas institucionales `/campus/miscursos.php` y paneles Moodle `/my/`.
- Catálogo compartido de foros por dominio mediante almacenamiento del userscript (Tampermonkey) dentro del mismo navegador.
- Migración de listas de foros anteriormente guardadas en el almacenamiento local de Moodle.
- Selección, edición y eliminación de foros desde el portal sin entrar manualmente en cada aula.
- Una acción para abrir el dominio Moodle de destino y consolidar automáticamente los foros activos; no se publica contenido de manera automática.
- Importación y exportación JSON de catálogos con varios dominios Moodle.
- Documentación sobre el alcance de las sesiones autenticadas y el aislamiento entre dominios.



## 1.10.1 - Correcciones y portabilidad

- Conversión de hipervínculos del portapapeles enriquecido a Markdown al pegar en los editores.
- Análisis de coincidencias del mensaje publicado más tolerante con cambios de formato efectuados por Moodle.
- Verificación de publicaciones nuevas por ID de mensaje y comparación con los mensajes anteriores al envío.
- Escaneo de publicaciones previas sin publicar y registro de destinos ya atendidos.
- Bloqueo de reintentos automáticos cuando el estado del envío es incierto, con resolución manual posterior.
- Importación y exportación JSON de la configuración de foros para respaldarla en Drive y utilizarla en otro equipo.
- Conservación de las opciones de activar, desactivar, renombrar y eliminar foros.
- Corrección del cálculo del plazo de 48 horas cuando Moodle no proporciona una fecha válida.

