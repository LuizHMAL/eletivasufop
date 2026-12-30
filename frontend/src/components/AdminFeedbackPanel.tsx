import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import './ModalsAndAdmin.css';

interface AvaliacaoItem {
  id: string;
  email: string;
  nome: string;
  compartilhar_nome: boolean;
  estrelas: number;
  mensagem: string;
  curso: string;
  formato_exportacao: string;
  total_cursadas: number;
  total_planejadas: number;
  criado_em: string;
}

interface MetricasResumo {
  total_eventos: number;
  visitantes_unicos: number;
  sessoes: number;
  page_views: number;
  percentual_mobile: number;
  downloads: number;
  importacoes: number;
  top_cursos: Array<{ curso: string; total: number }>;
  top_acoes: Array<{ acao: string; total: number }>;
}

interface AdminFeedbackPanelProps {
  apiBaseUrl: string;
  onExit: () => void;
}

const ADMIN_KEY_STORAGE = 'eletivasufop_admin_key';

export const AdminFeedbackPanel: React.FC<AdminFeedbackPanelProps> = ({ apiBaseUrl, onExit }) => {
  const [adminKey, setAdminKey] = useState(() => sessionStorage.getItem(ADMIN_KEY_STORAGE) || '');
  const [keyInput, setKeyInput] = useState('');
  const [items, setItems] = useState<AvaliacaoItem[]>([]);
  const [media, setMedia] = useState(0);
  const [storageMode, setStorageMode] = useState('');
  const [metricas, setMetricas] = useState<MetricasResumo | null>(null);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [ocultarIdentidades, setOcultarIdentidades] = useState(true);
  const [modoPrint, setModoPrint] = useState(false);

  const carregar = useCallback(
    async (chave: string) => {
      if (!chave.trim()) return;
      setLoading(true);
      setErro(null);
      try {
        const [res, metRes] = await Promise.all([
          axios.get<{
            avaliacoes: AvaliacaoItem[];
            total: number;
            media_estrelas: number;
            armazenamento: string;
          }>(`${apiBaseUrl}/api/avaliacoes`, {
            headers: { 'X-Admin-Key': chave.trim() },
          }),
          axios
            .get<MetricasResumo>(`${apiBaseUrl}/api/metricas/resumo`, {
              headers: { 'X-Admin-Key': chave.trim() },
            })
            .catch(() => null),
        ]);
        setItems(res.data.avaliacoes || []);
        setMedia(res.data.media_estrelas || 0);
        setStorageMode(res.data.armazenamento || '');
        if (metRes?.data) setMetricas(metRes.data);
        setAuthenticated(true);
        sessionStorage.setItem(ADMIN_KEY_STORAGE, chave.trim());
      } catch (err: unknown) {
        setAuthenticated(false);
        sessionStorage.removeItem(ADMIN_KEY_STORAGE);
        const msg =
          axios.isAxiosError(err) && err.response?.status === 401
            ? 'Chave de administrador incorreta.'
            : 'Não foi possível carregar as avaliações.';
        setErro(msg);
      } finally {
        setLoading(false);
      }
    },
    [apiBaseUrl]
  );

  useEffect(() => {
    if (adminKey) {
      carregar(adminKey);
    }
  }, [adminKey, carregar]);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setAdminKey(keyInput);
    carregar(keyInput);
  };

  const handleDelete = async (id: string) => {
    try {
      await axios.delete(`${apiBaseUrl}/api/avaliacoes/${id}`, {
        headers: { 'X-Admin-Key': adminKey },
      });
      setItems((prev) => prev.filter((i) => i.id !== id));
    } catch {
      setErro('Não foi possível remover esta avaliação.');
    }
  };

  const getDisplayName = (item: AvaliacaoItem) => {
    if (ocultarIdentidades) {
      return 'Estudante UFOP (Verificado)';
    }
    if (item.compartilhar_nome && item.nome) {
      return item.nome;
    }
    return 'Estudante UFOP (Anônimo)';
  };

  const getInitials = (item: AvaliacaoItem) => {
    if (!ocultarIdentidades && item.compartilhar_nome && item.nome) {
      const parts = item.nome.trim().split(/\s+/);
      return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'UF';
    }
    return 'UF';
  };

  if (!authenticated) {
    return (
      <div className="adminPage">
        <div className="adminLoginCard">
          <h2 style={{ margin: '0 0 0.35rem', color: '#7a1c1c' }}>Painel Privado · Eletivas UFOP</h2>
          <p style={{ margin: '0 0 1.25rem', fontSize: '0.86rem', color: '#475569' }}>
            Área exclusiva do desenvolvedor para visualizar avaliações e feedbacks dos alunos.
          </p>
          {erro && <div className="ufopErrorBox" style={{ marginBottom: '0.9rem' }}>{erro}</div>}
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div className="ufopField">
              <label htmlFor="admin-key-input">Chave de acesso</label>
              <input
                id="admin-key-input"
                type="password"
                className="ufopInput"
                placeholder="Digite sua chave admin"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="ufopPrimaryBtn" disabled={loading}>
              {loading ? 'Verificando...' : 'Entrar no Painel'}
            </button>
            <button
              type="button"
              onClick={onExit}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#64748b',
                cursor: 'pointer',
                fontSize: '0.84rem',
                marginTop: '0.2rem',
              }}
            >
              ← Voltar para o site
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="adminPage">
      <div className="adminShell">
        <div className="adminTopBar">
          <div className="adminBrand">
            <h1>Feedbacks Reais · Eletivas UFOP</h1>
            <p>
              Painel privado de avaliações dos estudantes da UFOP (ICEA · João Monlevade)
              {!modoPrint && storageMode ? ` · Armazenamento: ${storageMode}` : ''}
            </p>
          </div>

          <div className="adminControls">
            <button
              type="button"
              className={`adminToggleBtn ${ocultarIdentidades ? 'adminToggleBtnActive' : ''}`}
              onClick={() => setOcultarIdentidades((prev) => !prev)}
            >
              {ocultarIdentidades ? 'Nomes Tampados' : 'Nomes Autorizados Visíveis'}
            </button>
            <button
              type="button"
              className={`adminToggleBtn ${modoPrint ? 'adminToggleBtnActive' : ''}`}
              onClick={() => setModoPrint((prev) => !prev)}
            >
              {modoPrint ? 'Modo Print LinkedIn: Ativo' : 'Modo Print LinkedIn'}
            </button>
            {!modoPrint && (
              <>
                <button type="button" className="adminToggleBtn" onClick={() => carregar(adminKey)}>
                  ↻ Atualizar
                </button>
                <button type="button" className="adminToggleBtn" onClick={onExit}>
                  ← Voltar ao Site
                </button>
              </>
            )}
          </div>
        </div>

        <div className="adminKpiRow">
          <div className="adminKpiCard">
            <div className="adminKpiVal">{items.length}</div>
            <div className="adminKpiLbl">Downloads & Avaliações</div>
          </div>
          <div className="adminKpiCard">
            <div className="adminKpiVal">★ {media > 0 ? media.toFixed(1) : '—'} / 5,0</div>
            <div className="adminKpiLbl">Nota Média de Usabilidade</div>
          </div>
          <div className="adminKpiCard">
            <div className="adminKpiVal">
              {items.filter((i) => i.estrelas >= 4).length} / {items.length}
            </div>
            <div className="adminKpiLbl">Avaliações 4 ou 5 Estrelas</div>
          </div>
          {metricas && (
            <>
              <div className="adminKpiCard">
                <div className="adminKpiVal">{metricas.visitantes_unicos}</div>
                <div className="adminKpiLbl">Visitantes Únicos ({metricas.page_views} acessos)</div>
              </div>
              <div className="adminKpiCard">
                <div className="adminKpiVal">{metricas.percentual_mobile}%</div>
                <div className="adminKpiLbl">Acessos via Celular (Mobile)</div>
              </div>
              <div className="adminKpiCard">
                <div className="adminKpiVal">{metricas.importacoes}</div>
                <div className="adminKpiLbl">Grades / Planilhas Importadas</div>
              </div>
            </>
          )}
        </div>

        {metricas && metricas.top_cursos.length > 0 && (
          <div
            style={{
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '14px',
              padding: '1rem 1.2rem',
              marginBottom: '1.25rem',
            }}
          >
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#f8fafc', marginBottom: '0.6rem' }}>
              Cursos mais acessados (interações registradas)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {metricas.top_cursos.map((c) => (
                <span
                  key={c.curso}
                  style={{
                    background: 'rgba(255,255,255,0.12)',
                    color: '#f8fafc',
                    padding: '0.3rem 0.65rem',
                    borderRadius: '999px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                  }}
                >
                  {c.curso}: <strong>{c.total}</strong>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="adminChatFeed">
          {items.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#cbd5e1' }}>
              Nenhuma avaliação registrada ainda. Assim que os alunos baixarem a grade, os feedbacks aparecerão aqui em
              formato de chat!
            </div>
          ) : (
            items.map((item) => (
              <div key={item.id} className="adminChatBubble">
                <div className="adminAvatar">{getInitials(item)}</div>
                <div className="adminBubbleBody">
                  <div className="adminBubbleTop">
                    <div>
                      <span className="adminUserName">{getDisplayName(item)}</span>
                      {!modoPrint && !ocultarIdentidades && (
                        <span className="adminUserEmail">{item.email}</span>
                      )}
                    </div>
                    <div className="adminStars" title={`${item.estrelas} de 5 estrelas`}>
                      {'★'.repeat(item.estrelas)}
                      {'☆'.repeat(5 - item.estrelas)}
                    </div>
                  </div>

                  {item.mensagem ? (
                    <div className="adminMessage">“{item.mensagem}”</div>
                  ) : (
                    <div className="adminMessage" style={{ fontStyle: 'italic', color: '#64748b' }}>
                      Avaliou com {item.estrelas} estrela(s) ao baixar o planejamento.
                    </div>
                  )}

                  <div className="adminMetaRow">
                    {item.curso && <span className="adminPill">{item.curso}</span>}
                    <span>Baixou: {item.formato_exportacao.toUpperCase()}</span>
                    <span>
                      · {item.total_cursadas} cursadas / {item.total_planejadas} planejadas
                    </span>
                    <span>· {new Date(item.criado_em).toLocaleDateString('pt-BR')}</span>
                    {!modoPrint && (
                      <button
                        type="button"
                        className="adminDeleteBtn"
                        onClick={() => handleDelete(item.id)}
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
