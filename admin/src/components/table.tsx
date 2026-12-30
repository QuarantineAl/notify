import type { ReactNode } from 'react';

interface TableProps {
  // Of the columns. The last one may be empty, for buttons.
  heads: string[];
  rows: { key: string; cells: ReactNode[] }[];
}

// The columns are equally wide, whatever is in them, but the one of buttons.
// On a phone each row becomes a block that repeats the columns' names.
export function Table({ heads, rows }: TableProps) {
  return (
    <div className="panel">
      <table>
        <thead>
          <tr>{heads.map((head) => (head ? <th key={head}>{head}</th> : <td key="none" />))}</tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key}>
              {cells.map((cell, column) => (
                <td key={heads[column]} data-label={heads[column]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
