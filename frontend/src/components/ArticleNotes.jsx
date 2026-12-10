// Fim do texto: notas de rodapé e referências efetivamente citadas (a bibliografia recomendada vem depois, à parte).
const External = ({ href }) => <a href={href} target="_blank" rel="noopener noreferrer">{href}</a>

export function ArticleNotes({ notes = [], references = [] }) {
  return (
    <>
      {notes.length > 0 && (
        <section className="article-notes" aria-labelledby="titulo-notas">
          <h2 id="titulo-notas">NOTAS</h2>
          <ol>
            {notes.map(note => (
              <li key={note.number} id={`nota-${note.number}`}>
                {note.text}{note.text && note.source ? ' ' : ''}
                {note.source && <a href={`#referencia-${note.refId}`}>{note.source}</a>}
                {' '}<a className="note-back" href={`#chamada-${note.number}`} aria-label={`Voltar ao texto da nota ${note.number}`}>↩</a>
              </li>
            ))}
          </ol>
        </section>
      )}
      {references.length > 0 && (
        <section className="article-bibliography" aria-labelledby="titulo-referencias">
          <h2 id="titulo-referencias">REFERÊNCIAS</h2>
          <ul>
            {references.map(ref => (
              <li key={ref.id} id={`referencia-${ref.id}`}>
                {ref.before} <b>{ref.highlight}</b>{ref.after}
                {ref.url && <> <External href={ref.url} />.</>}
                {ref.accessed ? ` ${ref.accessed}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
