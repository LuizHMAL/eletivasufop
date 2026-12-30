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
        const res = await axios.get<{
          avaliacoes: AvaliacaoItem[];
          total: number;
          media_estrelas: number;
          armazenamento: string;
        }>(`${apiBaseUrl}/api/avaliacoes`, {
          headers: { 'X-Admin-Key': chave.trim() },
        });
        setItems(res.data.avaliacoes || []);
        setMedia(res.data.media_estrelas || 0);
        setStorageMode(res.data.armazenamento || '');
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
        </div>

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
