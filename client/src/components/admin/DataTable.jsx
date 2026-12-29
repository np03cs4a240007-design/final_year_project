// A data table for the admin area: a real <table> from medium screens up (sortable by eye,
// scannable columns), and one labelled card per row on phones so nothing scrolls sideways.
// columns: [{ key, header, render(row), className?, primary? }]; the primary column heads
// each card on small screens.
export default function DataTable({ caption, columns, rows, rowKey = (row) => row.id, rowClassName }) {
  const primary = columns.find((column) => column.primary) ?? columns[0];
  const others = columns.filter((column) => column !== primary);
  return (
    <>
      <div className="mt-2 hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wide text-sage">
              {columns.map((column) => (
                <th key={column.key} scope="col" className={`px-2 py-2 font-medium ${column.className ?? ''}`}>{column.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className={`border-b border-line align-top hover:bg-surface ${rowClassName?.(row) ?? ''}`}>
                {columns.map((column) => (
                  <td key={column.key} className={`px-2 py-2.5 ${column.className ?? ''}`}>{column.render(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-2 divide-y divide-line border-y border-line md:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={rowKey(row)} className={`py-3 text-sm ${rowClassName?.(row) ?? ''}`}>
            <div className="font-medium">{primary.render(row)}</div>
            <dl className="mt-1 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1">
              {others.map((column) => (
                <div key={column.key} className="contents">
                  <dt className="text-xs text-sage">{column.header}</dt>
                  <dd>{column.render(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
