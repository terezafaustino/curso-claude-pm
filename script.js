/* ─────────────────────────────────────────────────────────────────
   ArenaCash Protótipo — script.js
   Fluxo: Depositar → Escolher produto → Confirmar SMS → Sucesso
───────────────────────────────────────────────────────────────── */

// ── State ─────────────────────────────────────────────────────────
const state = {
  currentScreen: 1,
  depositAmount: '500,00',
  depositAmountRaw: 500,
  selectedBank: 'PIX',
  selectedProduct: 'CDB Banco Inter',
  selectedRate: '14,2%',
  otp: '',
  timerSeconds: 150,
  timerInterval: null,
  otpAttemptCount: 0,
};

let otpInputStarted  = false; // dispara otp_input_started apenas uma vez por sessão
let resendAttemptCount = 0;

// ── DOM helpers ───────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

// ── Analytics tracker ─────────────────────────────────────────────
// Formato: [ArenaCash Event] { event, ...properties }
// Em produção: substitua console.log pelo SDK de analytics (ex.: analytics.track)
function track(eventName, properties = {}) {
  console.log('[ArenaCash Event]', { event: eventName, ...properties });
}

// ── Screen name map ───────────────────────────────────────────────
const screenNames = {
  1: 'deposit',
  2: 'invest',
  3: 'sms_confirm',
  4: 'success',
};

// ── Navigation ────────────────────────────────────────────────────
function goTo(n) {
  const prev = $('screen' + state.currentScreen);
  if (prev) prev.classList.remove('active');

  for (let i = 1; i <= 3; i++) {
    const step = $('step' + i);
    if (!step) continue;
    step.classList.remove('active', 'done');
    if (i < n) step.classList.add('done');
    if (i === n) step.classList.add('active');
  }

  state.currentScreen = n;

  const next = $('screen' + n);
  if (next) next.classList.add('active');

  const pct = { 1: 33, 2: 66, 3: 100, 4: 100 }[n] ?? 33;
  $('progressFill').style.width = pct + '%';

  if (n === 3) startTimer();
  else stopTimer();

  clearErrors();
  window.scrollTo({ top: 0, behavior: 'smooth' });

  // ── Screen view events ──────────────────────────────────────────
  // Mapeamento: deposit_screen, invest_screen, sms_confirm_screen, investment_completed
  // Fonte: mapeamento-eventos-ativacao.md (Telas 1–4)
  if (n === 1) {
    track('deposit_screen', {
      user_id: 'demo_user',
      screen_name: 'deposit',
    });
  }
  if (n === 2) {
    track('invest_screen', {
      user_id: 'demo_user',
      screen_name: 'invest',
      amount_brl: state.depositAmountRaw,
      entry_point: 'deposit_flow',
    });
  }
  if (n === 3) {
    track('sms_confirm_screen', {
      user_id: 'demo_user',
      screen_name: 'sms_confirm',
      asset_id: state.selectedProduct,
      asset_name: state.selectedProduct,
      amount_brl: state.depositAmountRaw,
    });
  }
  if (n === 4) {
    track('investment_completed', {
      user_id: 'demo_user',
      screen_name: 'success',
      asset_id: state.selectedProduct,
      asset_name: state.selectedProduct,
      amount_brl: state.depositAmountRaw,
      deposit_method: state.selectedBank,
      otp_attempt_count: state.otpAttemptCount,
    });
  }
}

function goBack() {
  if (state.currentScreen > 1 && state.currentScreen < 4) {
    goTo(state.currentScreen - 1);
  }
}

// ── Screen 1 — Deposit ────────────────────────────────────────────

// Amount chips
// Evento: deposit_amount_chip_click | Fonte: mapeamento-eventos-ativacao.md (Tela 1)
$$('#chipGroup .chip').forEach((chip, index) => {
  chip.addEventListener('click', () => {
    $$('#chipGroup .chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');

    const raw = chip.dataset.raw;
    const fmt = chip.dataset.fmt;
    state.depositAmount    = fmt;
    state.depositAmountRaw = parseFloat(raw);

    $('depositValue').textContent   = fmt;
    $('balanceDisplay').textContent = fmt;
    $('summaryValue').textContent   = fmt;
    $('successValue').textContent   = fmt;

    updateEstimate();
    clearError('amountError');

    track('deposit_amount_chip_click', {
      user_id: 'demo_user',
      amount_brl: parseFloat(raw),
      chip_position: index + 1,
    });
  });
});

// Custom amount input
const customInput = $('customAmountInput');
if (customInput) {
  customInput.addEventListener('input', () => {
    let v = customInput.value.replace(/[^\d]/g, '');
    if (!v) { resetToDefaultAmount(); return; }

    const num = parseInt(v, 10);
    state.depositAmountRaw = num;

    const fmt = num.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    state.depositAmount = fmt;

    $('depositValue').textContent   = fmt;
    $('balanceDisplay').textContent = fmt;
    $('summaryValue').textContent   = fmt;
    $('successValue').textContent   = fmt;

    $$('#chipGroup .chip').forEach(c => c.classList.remove('active'));
    updateEstimate();
    clearError('amountError');
  });
}

function resetToDefaultAmount() {
  state.depositAmount    = '500,00';
  state.depositAmountRaw = 500;
  const defaultChip = document.querySelector('#chipGroup .chip[data-raw="500"]');
  if (defaultChip) defaultChip.classList.add('active');
  $('depositValue').textContent   = '500,00';
  $('balanceDisplay').textContent = '500,00';
  $('summaryValue').textContent   = '500,00';
  $('successValue').textContent   = '500,00';
  updateEstimate();
}

// Bank selection
// Evento: deposit_method_selected | Fonte: mapeamento-eventos-ativacao.md (Tela 1)
$$('#bankList .bank-item').forEach(item => {
  item.addEventListener('click', () => {
    $$('#bankList .bank-item').forEach(b => b.classList.remove('active'));
    item.classList.add('active');
    state.selectedBank = item.dataset.bank;
    updateInfoCard(item.dataset.bank);
    clearError('bankError');

    track('deposit_method_selected', {
      user_id: 'demo_user',
      deposit_method: item.dataset.bank,
    });
  });
});

function updateInfoCard(bank) {
  const card = $('depositInfoCard');
  if (!card) return;
  const messages = {
    'PIX':    'Via PIX, o saldo cai na sua conta ArenaCash em segundos — disponível para investir na hora.',
    'Itaú':   'TED Itaú processado em até 1 hora útil em dias úteis. Após a confirmação, o saldo fica disponível.',
    'Nubank': 'TED Nubank processado em até 1 hora útil em dias úteis. Após a confirmação, o saldo fica disponível.',
  };
  card.querySelector('p').textContent = messages[bank] || messages['PIX'];
}

// Continue button — Tela 1
// Evento: deposit_continue_click | Fonte: mapeamento-eventos-ativacao.md (Tela 1)
$('btnContinue1').addEventListener('click', () => {
  let valid = true;

  if (state.depositAmountRaw < 50) {
    showError('amountError', 'Valor mínimo para depósito é R$ 50,00.');
    valid = false;
  }
  if (state.depositAmountRaw > 100000) {
    showError('amountError', 'Valor máximo por transação é R$ 100.000,00.');
    valid = false;
  }
  if (!$$('#bankList .bank-item.active').length) {
    showError('bankError', 'Selecione uma forma de depósito para continuar.');
    valid = false;
  }

  track('deposit_continue_click', {
    user_id: 'demo_user',
    amount_brl: state.depositAmountRaw,
    deposit_method: state.selectedBank || null,
    validation_passed: valid,
  });

  if (valid) goTo(2);
});

// ── Screen 2 — Product selection ─────────────────────────────────

// Filter tabs
// Evento: filter_applied | Fonte: mapeamento-eventos-ativacao.md (Tela 2)
$$('#filterTabs .filter-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    $$('#filterTabs .filter-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const filterValue = tab.textContent.trim();
    filterProducts(filterValue);

    track('filter_applied', {
      user_id: 'demo_user',
      filter_type: 'category',
      filter_value: filterValue,
    });
  });
});

function filterProducts(category) {
  const cards = $$('.inv-card');
  cards.forEach(card => {
    const cat = card.dataset.category;
    const show = category === 'Todos' || cat === category;
    card.style.display = show ? '' : 'none';
  });

  const anyVisible = [...cards].some(c => c.style.display !== 'none');
  let empty = $('emptyProducts');
  if (!anyVisible) {
    if (!empty) {
      empty = document.createElement('p');
      empty.id = 'emptyProducts';
      empty.style.cssText = 'text-align:center;color:var(--n500);font-size:14px;padding:24px 0;';
      empty.textContent = 'Nenhum produto disponível nesta categoria no momento.';
      $('invList').appendChild(empty);
    }
  } else {
    if (empty) empty.remove();
  }
}

// Investment cards + "Investir →" buttons
// Eventos: asset_card_click, invest_click | Fonte: mapeamento-eventos-ativacao.md (Tela 2)
const allCards = [...$$('.inv-card')];

allCards.forEach((card, index) => {
  const position     = index + 1;
  const isRecommended = card.classList.contains('featured');

  // Clique no corpo do card → asset_card_click
  card.addEventListener('click', e => {
    if (e.target.closest('.btn-tertiary')) return;

    track('asset_card_click', {
      user_id: 'demo_user',
      asset_id: card.dataset.name,
      asset_name: card.dataset.name,
      asset_type: card.dataset.category,
      asset_rate: card.dataset.rate,
      position_in_list: position,
      is_recommended: isRecommended,
    });

    pickProduct(card);
  });

  // Botão "Investir →" → invest_click
  const btn = card.querySelector('.btn-tertiary');
  if (btn) btn.addEventListener('click', e => {
    e.stopPropagation();

    track('invest_click', {
      user_id: 'demo_user',
      asset_id: card.dataset.name,
      asset_name: card.dataset.name,
      asset_type: card.dataset.category,
      amount_brl: state.depositAmountRaw,
      position_in_list: position,
      is_recommended: isRecommended,
    });

    pickProduct(card);
  });
});

function pickProduct(card) {
  const name   = card.dataset.name;
  const rate   = card.dataset.rate;
  const minAmt = parseFloat(card.dataset.min || '0');

  if (state.depositAmountRaw < minAmt) {
    showToast(`Valor mínimo para ${name} é R$ ${minAmt.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}.`);
    return;
  }

  state.selectedProduct = name;
  state.selectedRate    = rate;

  $('summaryProduct').textContent = name;
  $('summaryRate').textContent    = rate + ' a.a.';
  $('successProduct').textContent = name;
  updateEstimate();

  goTo(3);
}

// ── Screen 3 — SMS OTP ────────────────────────────────────────────

const otpInput = $('otpInput');
const otpRow   = $('otpRow');

// Cliques no campo OTP → foca o input oculto (sem evento de tracking separado;
// o tracking real ocorre na primeira digitação via otp_input_started)
otpRow.addEventListener('click', focusOTP);
$('btnFocusOTP').addEventListener('click', focusOTP);

function focusOTP() {
  otpInput.focus();
}

// Digitação no OTP
// Evento: otp_input_started (dispara uma única vez na primeira digitação)
// Fonte: mapeamento-eventos-ativacao.md (Tela 3)
otpInput.addEventListener('input', () => {
  state.otp = otpInput.value.replace(/\D/g, '').slice(0, 6);
  otpInput.value = state.otp;

  if (!otpInputStarted && state.otp.length > 0) {
    otpInputStarted = true;
    track('otp_input_started', {
      user_id: 'demo_user',
      input_method: 'keyboard',
    });
  }

  renderOTP(state.otp);
  clearError('otpError');
});

otpInput.addEventListener('keydown', e => {
  if (e.key === 'Backspace' && state.otp.length === 0) return;
});

function renderOTP(val) {
  for (let i = 0; i < 6; i++) {
    const d = $('d' + i);
    d.classList.remove('filled', 'cursor');
    d.textContent = '';
    if (i < val.length)       { d.textContent = val[i]; d.classList.add('filled'); }
    else if (i === val.length) { d.classList.add('cursor'); }
  }
}

// Botões de demo do protótipo — não são ações reais de usuário
// Sugestão de evento: demo_otp_autofill_click / demo_otp_clear_click (segue padrão {objeto}_{ação})
$('btnTypeDemo').addEventListener('click', () => {
  track('demo_otp_autofill_click', {
    user_id: 'demo_user',
    prefilled_code: '482951',
  });
  typeDemo('482951');
});

$('btnClearOTP').addEventListener('click', () => {
  track('demo_otp_clear_click', { user_id: 'demo_user' });
  clearOTP();
});

function typeDemo(code) {
  clearOTP();
  let i = 0;
  const iv = setInterval(() => {
    state.otp += code[i];
    otpInput.value = state.otp;
    renderOTP(state.otp);
    i++;
    if (i >= code.length) clearInterval(iv);
  }, 120);
}

function clearOTP() {
  state.otp        = '';
  otpInput.value   = '';
  otpInputStarted  = false;
  renderOTP('');
  clearError('otpError');
}

// Confirmar aplicação
// Eventos: investment_confirmed, investment_confirm_failed | Fonte: mapeamento-eventos-ativacao.md (Tela 3)
$('confirmBtn').addEventListener('click', confirmInvestment);

function confirmInvestment() {
  if (state.otp.length < 6) {
    state.otpAttemptCount++;
    track('investment_confirm_failed', {
      user_id: 'demo_user',
      error_type: 'incomplete_otp',
      attempt_number: state.otpAttemptCount,
      asset_id: state.selectedProduct,
      amount_brl: state.depositAmountRaw,
    });
    showError('otpError', 'Digite os 6 dígitos do código para confirmar.');
    shakeOTP();
    return;
  }

  state.otpAttemptCount++;
  track('investment_confirmed', {
    user_id: 'demo_user',
    asset_id: state.selectedProduct,
    asset_name: state.selectedProduct,
    asset_type: 'Renda Fixa',
    amount_brl: state.depositAmountRaw,
    deposit_method: state.selectedBank,
    otp_attempt_count: state.otpAttemptCount,
  });

  stopTimer();
  goTo(4);
}

function shakeOTP() {
  otpRow.classList.remove('shake');
  void otpRow.offsetWidth;
  otpRow.classList.add('shake');
  otpRow.addEventListener('animationend', () => otpRow.classList.remove('shake'), { once: true });
}

// "Não recebi o SMS" → abre modal
// Evento: sms_help_click | Fonte: mapeamento-eventos-ativacao.md (Tela 3)
$('btnSMSHelp').addEventListener('click', () => {
  track('sms_help_click', { user_id: 'demo_user' });
  openModal('smsHelpModal');
});

// Reenviar SMS
// Evento: sms_resend_click | Fonte: mapeamento-eventos-ativacao.md (Tela 3)
$('resendBtn').addEventListener('click', () => {
  if ($('resendBtn').disabled) return;
  resendAttemptCount++;
  track('sms_resend_click', {
    user_id: 'demo_user',
    resend_attempt_number: resendAttemptCount,
  });
  clearOTP();
  startTimer();
  $('resendBtn').disabled          = true;
  $('resendBtn').style.opacity     = '0.35';
  $('resendBtn').style.cursor      = 'default';
  showToast('Novo código enviado para (11) ••••• 7823.');
});

// ── Screen 4 — Success ────────────────────────────────────────────

// "Ver minha carteira"
// Evento: portfolio_view_click | Fonte: mapeamento-eventos-ativacao.md (Tela 4)
$('btnViewPortfolio').addEventListener('click', () => {
  track('portfolio_view_click', {
    user_id: 'demo_user',
    amount_brl: state.depositAmountRaw,
    asset_id: state.selectedProduct,
  });
  goTo(1);
  resetFlow();
});

// "Fazer outra aplicação"
// Evento: new_investment_click | Fonte: mapeamento-eventos-ativacao.md (Tela 4)
$('btnNewInvestment').addEventListener('click', () => {
  track('new_investment_click', {
    user_id: 'demo_user',
    amount_brl: state.depositAmountRaw,
    asset_id: state.selectedProduct,
  });
  goTo(1);
  resetFlow();
});

// ── Timer ─────────────────────────────────────────────────────────
function startTimer() {
  stopTimer();
  state.timerSeconds = 150;
  renderTimer();
  state.timerInterval = setInterval(() => {
    state.timerSeconds--;
    renderTimer();
    if (state.timerSeconds <= 0) {
      stopTimer();
      const btn    = $('resendBtn');
      btn.disabled        = false;
      btn.style.opacity   = '1';
      btn.style.cursor    = 'pointer';
      const timerEl = $('timerDisplay');
      if (timerEl) timerEl.closest('.timer-txt').innerHTML = 'Código expirado. <span id="timerDisplay"></span>';
    }
  }, 1000);
}

function stopTimer() {
  if (state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; }
}

function renderTimer() {
  const m  = String(Math.floor(state.timerSeconds / 60)).padStart(2, '0');
  const s  = String(state.timerSeconds % 60).padStart(2, '0');
  const el = $('timerDisplay');
  if (el) el.textContent = m + ':' + s;
}

// ── Estimate calculator ───────────────────────────────────────────
function updateEstimate() {
  const rateMap = {
    'CDB Banco Inter':    0.142,
    'LCI Banco BTG':      0.128,
    'Tesouro IPCA+ 2035': 0.061,
  };
  const yearsMap = {
    'CDB Banco Inter':    2,
    'LCI Banco BTG':      1,
    'Tesouro IPCA+ 2035': 9,
  };
  const rate  = rateMap[state.selectedProduct]  ?? 0.142;
  const years = yearsMap[state.selectedProduct] ?? 2;
  const amt   = state.depositAmountRaw;
  const final = amt * Math.pow(1 + rate, years);
  const gain  = final - amt;
  const pct   = (gain / amt) * 100;

  const fmt = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const elFinal = $('estimateFinal');
  const elGain  = $('estimateGain');
  if (elFinal) elFinal.textContent = 'R$ ' + fmt(final);
  if (elGain)  elGain.textContent  = '+R$ ' + fmt(gain) + ' (+' + pct.toFixed(1) + '%)';

  const sf = $('successFinal');
  const sg = $('successGain');
  if (sf) sf.textContent = 'R$ ' + fmt(final);
  if (sg) sg.textContent = '+R$ ' + fmt(gain) + ' (+' + pct.toFixed(1) + '%)';
}

// ── Back buttons (por tela) ───────────────────────────────────────
// Eventos: deposit_back_click, invest_back_click, sms_confirm_back_click
// Fonte: mapeamento-eventos-ativacao.md (Telas 1–3)
// Nota: sms_confirm_back_click não está na planilha mas segue o padrão {tela}_back_click do guia
const backTrackers = {
  back1: () => track('deposit_back_click', {
    user_id: 'demo_user',
    amount_brl: state.depositAmountRaw,
    deposit_method: state.selectedBank,
  }),
  back2: () => track('invest_back_click', {
    user_id: 'demo_user',
    amount_brl: state.depositAmountRaw,
  }),
  back3: () => track('sms_confirm_back_click', {
    user_id: 'demo_user',
    asset_id: state.selectedProduct,
    amount_brl: state.depositAmountRaw,
  }),
};

['back1', 'back2', 'back3'].forEach(id => {
  const btn = $(id);
  if (btn) btn.addEventListener('click', () => {
    if (backTrackers[id]) backTrackers[id]();
    goBack();
  });
});

// ── Sidebar step clicks ───────────────────────────────────────────
// Sugestão de evento: flow_step_click (não mapeado; segue padrão {objeto}_{ação} do guia)
for (let i = 1; i <= 3; i++) {
  const step = $('step' + i);
  if (step) step.addEventListener('click', () => {
    if (i < state.currentScreen) {
      track('flow_step_click', {
        user_id: 'demo_user',
        step_number: i,
        current_screen: state.currentScreen,
      });
      goTo(i);
    }
  });
}

// ── Nav "+ Depositar" button ──────────────────────────────────────
// Evento: nav_deposit_click | Fonte: mapeamento-eventos-ativacao.md (Evento Global — Nav)
const navDeposit = $('navDeposit');
if (navDeposit) navDeposit.addEventListener('click', () => {
  track('nav_deposit_click', {
    user_id: 'demo_user',
    screen_name: screenNames[state.currentScreen] || 'unknown',
  });
  goTo(1);
  resetFlow();
});

// ── Nav links (Home, Investir, Carteira, Extrato) ─────────────────
// Sugestão de evento: nav_link_click (não mapeado; segue padrão {objeto}_{ação} do guia)
$$('.web-nav-links a').forEach(link => {
  link.addEventListener('click', () => {
    track('nav_link_click', {
      user_id: 'demo_user',
      link_label: link.textContent.trim(),
      screen_name: screenNames[state.currentScreen] || 'unknown',
    });
  });
});

// ── Nav user button ("Tereza F.") ─────────────────────────────────
// Sugestão de evento: nav_user_menu_click (não mapeado; segue padrão {objeto}_{ação} do guia)
const navUserBtn = document.querySelector('.nav-btn-ghost');
if (navUserBtn) navUserBtn.addEventListener('click', () => {
  track('nav_user_menu_click', {
    user_id: 'demo_user',
    screen_name: screenNames[state.currentScreen] || 'unknown',
  });
});

// ── Modal system ──────────────────────────────────────────────────
function openModal(id) {
  const m = $(id);
  if (!m) return;
  m.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  const m = $(id);
  if (!m) return;
  m.classList.remove('open');
  document.body.style.overflow = '';
}

// Fechar modal clicando no backdrop
// Sugestão de evento: modal_closed (não mapeado; segue padrão {objeto}_{estado} do guia)
$$('.modal-backdrop').forEach(m => {
  m.addEventListener('click', e => {
    if (e.target === m) {
      track('modal_closed', {
        user_id: 'demo_user',
        modal_name: m.id,
        close_method: 'backdrop_click',
      });
      closeModal(m.id);
    }
  });
});

// Botão X dentro do modal
$$('.modal-close').forEach(btn => {
  btn.addEventListener('click', () => {
    const m = btn.closest('.modal-backdrop');
    if (m) {
      track('modal_closed', {
        user_id: 'demo_user',
        modal_name: m.id,
        close_method: 'close_button',
      });
      closeModal(m.id);
    }
  });
});

// Tecla Escape fecha modal aberto
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    $$('.modal-backdrop.open').forEach(m => {
      track('modal_closed', {
        user_id: 'demo_user',
        modal_name: m.id,
        close_method: 'escape_key',
      });
      closeModal(m.id);
    });
  }
});

// Modal "Não recebi o SMS" — opção e-mail
// Evento: sms_help_email_click | Fonte: mapeamento-eventos-ativacao.md (Tela 3)
const btnEmailResend = $('btnEmailResend');
if (btnEmailResend) btnEmailResend.addEventListener('click', () => {
  track('sms_help_email_click', { user_id: 'demo_user' });
  closeModal('smsHelpModal');
  showToast('Código enviado para te***@email.com.');
});

// Modal "Não recebi o SMS" — corrigir número
// Evento: sms_help_fix_number_click | Fonte: mapeamento-eventos-ativacao.md (Tela 3)
const btnFixNumber = $('btnFixNumber');
if (btnFixNumber) btnFixNumber.addEventListener('click', () => {
  track('sms_help_fix_number_click', { user_id: 'demo_user' });
  closeModal('smsHelpModal');
  showToast('Redirecionando para editar seu cadastro…');
});

// ── Toast notification ────────────────────────────────────────────
function showToast(msg) {
  let toast = $('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.remove('toast-hide');
  toast.classList.add('toast-show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    toast.classList.remove('toast-show');
    toast.classList.add('toast-hide');
  }, 3000);
}

// ── Validation helpers ────────────────────────────────────────────
function showError(id, msg) {
  const el = $(id);
  if (!el) return;
  el.textContent   = msg;
  el.style.display = 'block';
}

function clearError(id) {
  const el = $(id);
  if (el) el.style.display = 'none';
}

function clearErrors() {
  $$('.field-error').forEach(e => { e.style.display = 'none'; });
}

// ── Reset flow ────────────────────────────────────────────────────
function resetFlow() {
  clearOTP();
  stopTimer();
  clearErrors();
  state.otpAttemptCount = 0;
  resendAttemptCount    = 0;
  $$('.flow-step').forEach(s => s.classList.remove('active', 'done'));
  $('step1').classList.add('active');
  $$('#bankList .bank-item').forEach(b => b.classList.remove('active'));
  const firstBank = document.querySelector('#bankList .bank-item');
  if (firstBank) firstBank.classList.add('active');
  state.selectedBank = 'PIX';
}

// ── Init ──────────────────────────────────────────────────────────
renderOTP('');
updateEstimate();
// Dispara screen view da tela inicial sem chamar goTo (evita animação no carregamento)
track('deposit_screen', { user_id: 'demo_user', screen_name: 'deposit', entry_point: 'direct' });
