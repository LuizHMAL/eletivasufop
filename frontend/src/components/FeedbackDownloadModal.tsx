import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import './ModalsAndAdmin.css';

const LAST_REVIEW_STORAGE_KEY = 'eletivasufop_last_review_ts';
const REVIEW_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export type ExportFormat = 'pdf' | 'csv' | 'json';

interface FeedbackDownloadModalProps {
  open: boolean;
  formato: ExportFormat;
  cursoLabel: string;
  totalCursadas: number;
  totalPlanejadas: number;
  apiBaseUrl: string;
  onClose: () => void;
  onCompleteDownload: (formato: ExportFormat) => void;
}

const STAR_LABELS = ['', 'Precisa melhorar', 'Razoável', 'Bom', 'Muito bom', 'Excelente!'];

const FORMAT_LABELS: Record<ExportFormat, string> = {
  pdf: 'PDF do Planejamento',
  csv: 'Planilha (.csv)',
  json: 'Backup Completo (.json)',
};

export const FeedbackDownloadModal: React.FC<FeedbackDownloadModalProps> = ({
  open,
  formato,
  cursoLabel,
  totalCursadas,
  totalPlanejadas,
  apiBaseUrl,
  onClose,
  onCompleteDownload,
}) => {
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [compartilharNome, setCompartilharNome] = useState(false);
  const [estrelas, setEstrelas] = useState(5);
  const [hoverStar, setHoverStar] = useState(0);
  const [mensagem, setMensagem] = useState('');
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [jaAvaliouRecentemente, setJaAvaliouRecentemente] = useState(false);
  const openedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (open) {
      openedAtRef.current = Date.now();
      setErro(null);
      try {
        const lastTs = Number(localStorage.getItem(LAST_REVIEW_STORAGE_KEY) || '0');
        setJaAvaliouRecentemente(lastTs > 0 && Date.now() - lastTs < REVIEW_COOLDOWN_MS);
      } catch {
        setJaAvaliouRecentemente(false);
      }
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    const emailClean = email.trim();
    if (!emailClean || !emailClean.includes('@') || !emailClean.split('@')[1]?.includes('.')) {
      setErro('Informe um e-mail válido para liberar o download.');
      return;
    }

    if (compartilharNome && !nome.trim()) {
      setErro('Informe seu nome para concluir a autorização de divulgação ou desmarque a opção para enviar de forma anônima.');
      return;
    }

    setSubmitting(true);
    try {
      await axios.post(`${apiBaseUrl}/api/avaliacoes`, {
        email: emailClean,
        nome: compartilharNome ? nome.trim() : '',
        compartilhar_nome: compartilharNome && nome.trim().length > 0,
        estrelas,
        mensagem: mensagem.trim(),
        curso: cursoLabel,
        formato_exportacao: formato,
        total_cursadas: totalCursadas,
        total_planejadas: totalPlanejadas,
        website,
        elapsed_ms: Date.now() - openedAtRef.current,
      });
      try {
        localStorage.setItem(LAST_REVIEW_STORAGE_KEY, String(Date.now()));
      } catch {
        // ignore storage errors
      }
      onCompleteDownload(formato);
      onClose();
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        onCompleteDownload(formato);
        onClose();
        return;
      }
      const msg =
        axios.isAxiosError(err) && err.response?.data?.detail
          ? String(err.response.data.detail)
          : 'Não foi possível enviar sua avaliação agora. Tente novamente.';
      setErro(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const activeStar = hoverStar || estrelas;

  return (
    <div className="ufopModalOverlay" onClick={onClose}>
      <div className="ufopModalCard" onClick={(e) => e.stopPropagation()}>
        <div className="ufopModalHeader">
          <div>
            <h3>Antes de baixar seu {FORMAT_LABELS[formato]}</h3>
            <p>Leva 10 segundos e ajuda muito a melhorar o projeto!</p>
          </div>
          <button type="button" className="ufopModalClose" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>

        <form className="ufopModalBody" onSubmit={handleSubmit}>
          {jaAvaliouRecentemente && (
            <div
              style={{
                background: '#f0fdf4',
                border: '1px solid #86efac',
                borderRadius: 6,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <span style={{ fontSize: '0.84rem', color: '#166534', fontWeight: 600 }}>
                Você já enviou sua avaliação recentemente — obrigado!
              </span>
              <button
                type="button"
                className="ufopPrimaryBtn"
                onClick={() => {
                  onCompleteDownload(formato);
                  onClose();
                }}
              >
                Baixar {FORMAT_LABELS[formato]} direto
              </button>
            </div>
          )}

          {/* Campo honeypot invisível para bloquear bots de spam */}
          <div style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }} aria-hidden="true">
            <label htmlFor="fb-website">Website</label>
            <input
              id="fb-website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          {erro && <div className="ufopErrorBox">{erro}</div>}

          <div className="ufopField">
            <label htmlFor="fb-email">Seu e-mail *</label>
            <input
              id="fb-email"
              type="email"
              required
              className="ufopInput"
              placeholder="seu.nome@aluno.ufop.edu.br"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="ufopField">
            <label>O que achou da usabilidade? *</label>
            <div className="ufopStarRow">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`ufopStarBtn ${n <= activeStar ? 'ufopStarActive' : ''}`}
                  onMouseEnter={() => setHoverStar(n)}
                  onMouseLeave={() => setHoverStar(0)}
                  onClick={() => setEstrelas(n)}
                  aria-label={`${n} estrelas`}
                >
                  ★
                </button>
              ))}
              <span className="ufopStarHint">{STAR_LABELS[activeStar]}</span>
            </div>
          </div>

          <div className="ufopField">
            <label htmlFor="fb-msg">Deixe uma mensagem rápida (opcional)</label>
            <textarea
              id="fb-msg"
              rows={3}
              className="ufopTextarea"
              placeholder="Ex.: Ajudou muito a montar minha grade do próximo semestre!"
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              disabled={submitting}
              maxLength={500}
            />
          </div>

          <label className="ufopCheckRow">
            <input
              type="checkbox"
              checked={compartilharNome}
              onChange={(e) => setCompartilharNome(e.target.checked)}
              disabled={submitting}
            />
            <span>
              <strong>Termo de Consentimento — Autorizo divulgar minha avaliação e meu nome</strong> como depoimento do
              projeto (ex.: portfólio e LinkedIn). Meu e-mail <strong>nunca</strong> será exibido publicamente. Se
              desmarcado, a avaliação permanece anônima.
            </span>
          </label>

          {compartilharNome && (
            <div className="ufopField">
              <label htmlFor="fb-nome">Seu nome completo ou como prefere aparecer *</label>
              <input
                id="fb-nome"
                type="text"
                required
                className="ufopInput"
                placeholder="Ex.: Ana Paula Silva"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                disabled={submitting}
                maxLength={100}
              />
            </div>
          )}

          <button type="submit" className="ufopPrimaryBtn" disabled={submitting}>
            {submitting ? 'Enviando e liberando download...' : `Enviar avaliação e baixar ${FORMAT_LABELS[formato]}`}
          </button>

          <p style={{ margin: 0, fontSize: '0.73rem', color: '#64748b', textAlign: 'center', lineHeight: 1.4 }}>
            Privacidade (LGPD): seu e-mail não será compartilhado nem divulgado publicamente.
          </p>
        </form>
      </div>
    </div>
  );
};
