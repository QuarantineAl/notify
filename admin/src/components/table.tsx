import type { MouseEvent, ReactNode } from 'react';

interface TableProps {
  // `numbers`: all columns but the first are to the right. `by-type`: without
  // a state at the end, and `no-email` also without that column; the others
  // stay where they are.
  look?: 'numbers' | 'numbers by-type' | 'numbers by-type no-email';
  // Of the columns. The last one may be empty, for buttons.
  heads: string[];
  // `onOpen`: a click anywhere on the row does the same as its link.
  rows: { key: string; cells: ReactNode[]; onOpen?: () => void }[];
}

// The columns are equally wide, whatever is in them, but the one of buttons.
// On a phone each row becomes a block that repeats the columns' names.
export function Table({ look, heads, rows }: TableProps) {
  return (
    <div className="panel">
      <table className={look}>
        <thead>
          <tr>
            {heads.map((head) =>
              head ? (
                <th key={head} data-head={head}>
                  {head}
                </th>
              ) : (
                <td key="none" />
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells, onOpen }) => (
            <tr
              key={key}
              className={onOpen && 'opens'}
              onClick={onOpen && ((event) => isBesideLink(event) && onOpen())}
            >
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

// The link itself knows what to do, also in a new tab.
const isBesideLink = ({ target }: MouseEvent): boolean => !(target as Element).closest('a');
