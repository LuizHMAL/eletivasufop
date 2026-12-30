import React, { useState } from 'react';
import type { Materia, MateriaStatus } from '../types/materia';
import { DisponiveisTable } from './DisponiveisTable';
import { DisponiveisGrafo } from './DisponiveisGrafo';

interface DisponiveisViewProps {
  materiasStatusMap: Map<string, MateriaStatus>;
  materiasMap: Map<string, Materia>;
  cursadas: Set<string>;
  planejadas?: Set<string>;
  onToggleMateria: (novoSet: Set<string>) => void;
}

type ModoVisualizacao = 'tabela' | 'grafo';

export const DisponiveisView: React.FC<DisponiveisViewProps> = ({
  materiasStatusMap,
  materiasMap,
  cursadas,
  planejadas,
  onToggleMateria,
}) => {
  const [modo, setModo] = useState<ModoVisualizacao>('tabela');

  const totalDisponiveis = Array.from(materiasStatusMap.values()).filter(
    (m) => m.status === 'disponivel'
  ).length;

  return (
    <section style={{ marginBottom: '2.5rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '1.5rem',
              fontWeight: 700,
              margin: 0,
              color: 'var(--ufop-text)',
            }}
          >
            Matérias e Eletivas Disponíveis
          </h2>
          <span
            style={{
              backgroundColor: 'var(--ufop-warning-bg)',
              color: 'var(--ufop-warning)',
              border: '1px solid var(--ufop-warning-border)',
              padding: '0.2rem 0.7rem',
              borderRadius: '9999px',
              fontSize: '0.8rem',
              fontWeight: 700,
            }}
          >
            {totalDisponiveis} prontas para cursar
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            backgroundColor: 'var(--ufop-surface-container)',
            border: '1px solid var(--ufop-outline-soft)',
            borderRadius: '8px',
            padding: '3px',
            gap: '4px',
          }}
        >
          <button
            type="button"
            onClick={() => setModo('tabela')}
            style={{
              border: 'none',
              padding: '0.45rem 0.95rem',
              borderRadius: '6px',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: 'pointer',
              backgroundColor: modo === 'tabela' ? 'var(--ufop-primary)' : 'transparent',
              color: modo === 'tabela' ? '#ffffff' : 'var(--ufop-text-muted)',
              transition: 'all 0.15s ease',
            }}
          >
            Ver em Tabela
          </button>

          <button
            type="button"
            onClick={() => setModo('grafo')}
            style={{
              border: 'none',
              padding: '0.45rem 0.95rem',
              borderRadius: '6px',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: 'pointer',
              backgroundColor: modo === 'grafo' ? 'var(--ufop-primary)' : 'transparent',
              color: modo === 'grafo' ? '#ffffff' : 'var(--ufop-text-muted)',
              transition: 'all 0.15s ease',
            }}
          >
            Ver em Grafo
          </button>
        </div>
      </div>

      {modo === 'tabela' ? (
        <DisponiveisTable
          materiasStatusMap={materiasStatusMap}
          materiasMap={materiasMap}
          cursadas={cursadas}
          onToggleMateria={onToggleMateria}
        />
      ) : (
        <DisponiveisGrafo
          materiasStatusMap={materiasStatusMap}
          materiasMap={materiasMap}
          cursadas={cursadas}
          planejadas={planejadas}
          onToggleMateria={onToggleMateria}
        />
      )}
    </section>
  );
};
