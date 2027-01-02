    // Intelligent Workspace / Phase 1A: isolated account shortcuts.
    function renderWorkspaceAccountShortcuts() {
      const shell = document.getElementById('workspaceAccountShortcuts');
      const list = document.getElementById('workspaceAccountList');
      if (!shell || !list) return;
      const b = state.bootstrap;
      const hide = !b || state.masked || Boolean(b.privacy && b.privacy.hideIncome);
      if (hide) {
        shell.hidden = true;
        list.textContent = '';if(list.dataset)list.dataset.signature='';
        return;
      }
      const groups = getNormalizedAccountGroups();
      const grouped = new Map();
      const seen = new Set();
      (groups.all || []).forEach(account => {
        const code = String(account.accountCode || '').trim();
        const label = String(account.label || '').trim();
        const group = String(account.group || 'Other accounts');
        if (!code || !label || seen.has(code)) return;
        seen.add(code);
        if (!grouped.has(group)) grouped.set(group, []);
        grouped.get(group).push({code, label});
      });
      // Avoid resetting keyboard focus when the same data rerenders.
      const signature = JSON.stringify(Array.from(grouped.entries()));
      if (list.dataset.signature !== signature || !list.childElementCount) {
        list.textContent = '';
        grouped.forEach((accounts, group) => {
          const section = document.createElement('details');
          section.className='workspace-account-group-details';
          const title = document.createElement('summary');
          title.textContent = group+' ('+accounts.length+')';
          section.appendChild(title);list.appendChild(section);
          accounts.forEach(account => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'workspace-account-btn';
            button.textContent = account.label;
            button.addEventListener('click', () => openAccountDetailSheet(account.code));
            section.appendChild(button);
          });
        });
        list.dataset.signature = signature;
      }
      shell.hidden = grouped.size === 0;
    }

    // Workspace subnavigation only targets existing rendered cards or supported ledger views.
    function openWorkspaceSection(key) {
      if (!state.bootstrap) return;
      if (key === 'report') { openExecutiveReportSheet(); return; }
      if (key === 'ledger:all' || key === 'ledger:review' || key === 'ledger:transfer') {
        if (state.tab !== 'ledger') return;
        resetDiscoveryLedger();
        state.ledgerQuickChip = key.split(':')[1];
        if (state.ledgerQuickChip === 'review') state.ledgerScope = 'all';
        switchTab('ledger', true);
        return;
      }
      if (state.homeViewMode === 'horizon' && state.tab === 'home' &&
          ['home_flow_journey','home_daily_preview','home_health_card'].includes(key)) {
        state.homeViewMode = 'classic';
        renderActiveTab();
      }
      // Keys are authored destinations, not untrusted ledger or AI values.
      if (!/^(home|flow|ledger|acc|plan|dq)_[a-z0-9_]+$/.test(key)) return;
      if ((key === 'acc_banks_v7' || key === 'acc_cards_v7') && state.tab === 'accounts' && state.accountGroupFilter && state.accountGroupFilter !== 'all') {
        setAccountGroupFilter('all');
      }
      const target = document.querySelector('[data-card-key="' + key + '"]');
      if (!target) {
        showToast('info', 'Not available in this view', 'Try a different reporting scope or wait for data synchronization.');
        return;
      }
      state.activeCardFocus = key;
      const label = CARD_DISPLAY_LABELS[key] || ({
        home_health_card:'Financial readiness', acc_banks_v7:'Bank accounts',
        acc_cards_v7:'Credit cards', acc_holdings:'Investments', acc_recon:'Reconciliation',
        plan_weather:'Financial Weather', plan_gravity:'Commitments',
        ledger_invisible_money:'Recurring spending', dq_v1_info:'Background checks & audit'
      })[key] || getTabDisplayName(state.tab);
      const trail = [{label:getTabDisplayName(state.tab),tab:state.tab,cardKey:''},{label:label,tab:state.tab,cardKey:key}];
      pushNavHistory({trail:trail,cardKey:key,label:label,drawer:null});
      scrollToAnalyticsCard(key);
    }

    // Workspace notification model: read-only, session-level acknowledgements.
    // No private labels, amounts, account IDs or source messages in notice identifiers.
    function workspacePendingVerifierCount(b) {
      const q=b&&b.aiQueue;
      if(!q)return 0;
      if(Array.isArray(q.items))return q.items.filter(x=>x&&x.isPending).length;
      const count=Number(q.pendingCount);return Number.isFinite(count)&&count>0?Math.floor(count):0;
    }
    function workspaceReminderDays() {
      if([0,1,3,7].includes(state.workspaceReminderDays))return state.workspaceReminderDays;
      try {const val=localStorage.getItem('finora_workspace_reminder_days');if(val!==null&&[0,1,3,7].includes(Number(val)))return Number(val);}catch(e){}
      return 3;
    }
    function setWorkspaceReminderDays(value) {
      if(![0,1,3,7].includes(Number(value)))return;
      state.workspaceReminderDays=Number(value);
      try{localStorage.setItem('finora_workspace_reminder_days',String(value));}catch(e){}
      syncWorkspaceNotificationBadge();refreshWorkspaceOverviewExtras();openWorkspaceNotifications();
    }
    function workspaceNoticeModel(b, freshness, currentScope, today, reminderDays=3) {
      const out = [];
      const add=(key,kind,title,detail,action,priority,cta)=>out.push({key,kind,title,detail,action,priority,cta});
      if (/history incomplete|sync error|sync failed/i.test(freshness || '')) add('sync-failed','Action','Synchronization needs attention','Some records may not be current. Retry the connection.','refresh','action','Retry sync');
      if (!b) return out;
      const dq = b.dataIntegrity || {}, f = b.forecast || {};
      const urgent = Number(dq.urgentActionableCount);
      const total = Number(dq.actionableLooseEndsCount);
      const pending=workspacePendingVerifierCount(b);
      if(pending>0)add('verifier:'+pending,'Action','Verifier confirmation needed',pending+' proposed correction'+(pending===1?'':'s')+' awaiting your decision.','verifier','action','Review corrections');
      if (Number.isFinite(urgent) && urgent > 0) add('review:'+urgent,'Action','Ledger review needed',urgent+' urgent checks · all accounts','health','action','Review ledger');
      if (!b.isPartialHistory && dq.isReconciled===false) add('balance-check','System','Balance difference noted','Ledger and balance evidence need comparison. Separate from urgent transaction reviews.','health','info','Check balances');
      if (Number.isFinite(total) && Number.isFinite(urgent) && total > urgent) add('mapping:'+(total-urgent),'System','Account mapping cleanup',(total-urgent)+' additional records · all accounts','health','info','Inspect');
      if (currentScope && !b.isPartialHistory && !(b.privacy && b.privacy.hideIncome)) {
        if (f.shortfallRisk) add('forecast-risk','Action','Forecast buffer risk','Projected cash may fall below the configured buffer.','plan','action','Check forecast');
        const next = (f.upcomingEvents || []).filter(e=>e.kind==='commitment' && /^\d{4}-\d{2}-\d{2}$/.test(e.date||'') && (!today||e.date>=today)).sort((a,z)=>String(a.date).localeCompare(String(z.date)))[0];
        if(next){
          const days=today?Math.round((Date.parse(next.date+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000):null;
          const near=reminderDays>0&&days!==null&&days>=0&&days<=reminderDays;
          add('commitment:'+next.date,'Upcoming','Upcoming commitment',(days===null?next.date:days===0?'Due today':'Due in '+days+' day'+(days===1?'':'s'))+' · schedule only, not payment confirmation','plan',near?'reminder':'info','View plan');
        }
      }
      return out;
    }
    function getWorkspaceNotices() {
      const fresh = document.getElementById('freshnessLabel');
      const b = state.bootstrap;
      const scoped = b && b.periodAnalytics && b.periodAnalytics[state.viewMode] && b.periodAnalytics[state.viewMode][state.period];
      const today=new Date(Date.now()+330*60000).toISOString().slice(0,10);
      return workspaceNoticeModel(b, state.workspaceSyncFailed?'Sync error':fresh ? fresh.textContent : '', Boolean(!state.filterAccount && !state.masked && scoped && scoped.isPartialMonth && state.period===today.slice(0,7)),today,workspaceReminderDays());
    }
    function workspaceReadSet() {
      if (!state.workspaceReadNotices) state.workspaceReadNotices = new Set();
      return state.workspaceReadNotices;
    }
    function workspaceAttentionCount(notices,read) {return notices.filter(n=>n.priority==='action'||(n.priority==='reminder'&&!read.has(n.key))).length;}
    function syncWorkspaceNotificationBadge() {
      const badge = document.getElementById('workspaceNoticeCount');
      const btn = document.getElementById('btnWorkspaceNotice');
      if (!badge || !btn) return;
      const notices = getWorkspaceNotices(), read = workspaceReadSet();
      const keys = new Set(notices.map(n=>n.key));
      for (const key of read) if (!keys.has(key)) read.delete(key);
      const n = workspaceAttentionCount(notices,read);
      badge.hidden = !n; badge.textContent = n > 9 ? '9+' : String(n);
      btn.setAttribute('aria-label','Attention centre'+(n?' · '+n+' items need attention':' · No urgent attention'));
      btn.title=n?n+' attention items':'Attention centre';
    }
    function markWorkspaceNoticesRead() {
      getWorkspaceNotices().filter(n=>n.priority==='reminder').forEach(n=>workspaceReadSet().add(n.key));
      syncWorkspaceNotificationBadge();refreshWorkspaceOverviewExtras();openWorkspaceNotifications();
    }
    function openWorkspaceNoticeAction(action) {
      closeSheet();
      if (action==='health'||action==='verifier') {
        switchTab('integrity',true);
        if(action==='verifier'){const q=document.getElementById('workspaceVerifierQueue');if(q&&q.scrollIntoView)q.scrollIntoView({block:'start',behavior:'auto'});}
      }
      else if (action==='plan') switchTab('planning',true);
      else if (action==='refresh') document.getElementById('btnRefresh').click();
    }
    function setWorkspaceNoticeFilter(filter){state.workspaceNoticeFilter=['Attention','All','Action','Upcoming','System'].includes(filter)?filter:'Attention';openWorkspaceNotifications();}
    function openWorkspaceNotifications() {
      const notices = getWorkspaceNotices(), read = workspaceReadSet();
      const filter=state.workspaceNoticeFilter||'Attention';
      const count=workspaceAttentionCount(notices,read);
      const selected=notices.filter(n=>filter==='Attention'?(n.priority==='action'||(n.priority==='reminder'&&!read.has(n.key))):filter==='All'||n.kind===filter).sort((a,b)=>({action:0,reminder:1,info:2}[a.priority]-({action:0,reminder:1,info:2}[b.priority])));
      const rows=selected.map(n=>'<div class="workspace-attention-row" data-priority="'+n.priority+'"><div><small class="c-muted">'+(n.priority==='action'?'Action required':n.priority==='reminder'&&!read.has(n.key)?'Reminder':'For your awareness')+'</small><div><strong>'+esc(n.title)+'</strong></div><div class="c-muted">'+esc(n.detail)+'</div></div><button type="button" class="pill workspace-action" onclick="openWorkspaceNoticeAction(\''+n.action+'\')">'+esc(n.cta)+' →</button></div>').join('');
      const status=count?count+' item'+(count===1?' needs':'s need')+' your attention':!state.bootstrap?'Waiting for financial data':state.bootstrap.isPartialHistory?'Current view ready · history still incomplete':'Nothing urgent right now';
      openSheet('Your attention','<strong>'+esc(status)+'</strong><p class="c-muted">Only unresolved actions and nearby reminders activate the bell. Acknowledging a reminder does not approve a correction or mark a bill paid.</p><div class="quick-chip-bar">'+['Attention','All','Action','Upcoming','System'].map(k=>'<button class="pill '+(filter===k?'active':'')+'" onclick="setWorkspaceNoticeFilter(\''+k+'\')">'+k+'</button>').join('')+'</div>'+(rows||'<p class="c-muted">No items in this view. Select All or System to see informational notices.</p>')+'<div class="workspace-config-row"><label for="workspaceReminderDays">Bill reminders</label><select id="workspaceReminderDays" onchange="setWorkspaceReminderDays(this.value)">'+[0,1,3,7].map(n=>'<option value="'+n+'" '+(n===workspaceReminderDays()?'selected':'')+'>'+(n===0?'Off':n+' day'+(n===1?'':'s')+' before')+'</option>').join('')+'</select></div><p class="c-muted">Reminder preference is browser-local; acknowledgements last for this session.</p><button class="pill" onclick="markWorkspaceNoticesRead()">Acknowledge reminders</button> <button class="pill" onclick="openWorkspaceConnections()">Data connections</button>');
    }
    function openWorkspaceFeedback() {
      openSheet('Send feedback','<p>Report a reproducible issue or suggest a feature in the FINORA repository.</p><p class="c-muted">GitHub issues are public. Remove account names, balances, transaction IDs, source messages, workbook URLs and credentials. FINORA does not attach or transmit any ledger information.</p><a class="pill active" target="_blank" rel="noopener noreferrer" href="https://github.com/asish312/FINORA-Living-World/issues/new">Open feedback form ↗</a>');
    }
    function openWorkspaceConnections() {
      const fresh = document.getElementById('freshnessLabel');
      const b = state.bootstrap;
      const status = fresh ? fresh.textContent : 'Not loaded';
      openSheet('Data connections','<p class="c-muted">Existing architecture and observed app snapshot; not a connection health test.</p><div class="kv"><span>Google Sheets ledger</span><strong>'+esc(b?status:'Not loaded')+'</strong></div><div class="kv"><span>SMS / Email via iOS Shortcuts</span><span>Configured workflow · verify in Data Health</span></div><div class="kv"><span>Gemini interpretation</span><span>'+esc(isAiEnabled()?'Enabled locally · connectivity not tested':'Disabled')+'</span></div><div class="kv"><span>Bank statements / receipts</span><span>Local CSV preview · receipt adapter not connected</span></div><div class="kv"><span>Account Aggregator</span><span>Research only · not connected</span></div><button class="pill" onclick="closeSheet();switchTab(\'integrity\',true)">Data Health</button> <button class="pill" onclick="closeSheet();document.getElementById(\'btnRefresh\').click()">Refresh</button> <button class="pill" onclick="openWorkspaceStatementPreview()">Preview CSV</button>');
    }

    // Presentation-only preferences: store only fixed boolean keys, never financial data.
    function workspaceWidgetPrefs() {
      const defaults={story:true,ai:true,radar:true,attention:true,capacity:true};
      try { const raw=JSON.parse(localStorage.getItem('finora_workspace_widgets_v1')||'{}'); Object.keys(defaults).forEach(k=>{if(typeof raw[k]==='boolean')defaults[k]=raw[k];}); } catch(e){}
      return Object.assign(defaults,state.workspaceWidgetPrefs||{});
    }
    function setWorkspaceWidget(key,value) {
      const prefs=workspaceWidgetPrefs();
      if (!Object.prototype.hasOwnProperty.call(prefs,key)) return;
      prefs[key]=Boolean(value); state.workspaceWidgetPrefs=prefs;
      try {localStorage.setItem('finora_workspace_widgets_v1',JSON.stringify(prefs));}catch(e){}
      if(state.tab==='home')renderActiveTab();
      openWorkspaceCustomize();
    }
    function openWorkspaceCustomize() {
      const prefs=workspaceWidgetPrefs(), labels={story:'Expanded story chapters',ai:'Optional AI brief',radar:'Financial health radar',attention:'Needs attention',capacity:'Available spending estimate'};
      openSheet('Customize Overview','<p class="c-muted">Browser-local preferences. Money Flow and Daily Spending Calendar remain available.</p>'+Object.keys(labels).map(k=>'<label class="workspace-config-row"><span>'+labels[k]+'</span><input type="checkbox" '+(prefs[k]?'checked':'')+' onchange="setWorkspaceWidget(\''+k+'\',this.checked)"></label>').join('')+'<button class="pill" onclick="resetWorkspaceWidgets()">Reset defaults</button>');
    }
    function resetWorkspaceWidgets() {
      state.workspaceWidgetPrefs={story:true,ai:true,radar:true,attention:true,capacity:true};
      try{localStorage.removeItem('finora_workspace_widgets_v1');}catch(e){}
      if(state.tab==='home')renderActiveTab();openWorkspaceCustomize();
    }
    function refreshWorkspaceOverviewExtras() {
      const el=document.getElementById('workspaceOverviewExtras');if(!el||!state.bootstrap||!['home','flow'].includes(state.tab))return;
      if(document.activeElement&&el.contains&&el.contains(document.activeElement))return;
      const a=getActiveAnalytics();if(a)el.innerHTML=renderWorkspaceOverviewExtras(a);
    }
    function renderWorkspaceOverviewExtras(a) {
      const prefs=workspaceWidgetPrefs(), b=state.bootstrap||{}, sb=a.salaryBurn||{};
      const eligible=!state.filterAccount&&a.isPartialMonth&&!b.isPartialHistory&&!b.privacy?.hideIncome&&Number.isFinite(sb.remainingSafePool);
      const notices=getWorkspaceNotices().filter(n=>n.priority==='action'||(n.priority==='reminder'&&!workspaceReadSet().has(n.key)));
      const cards=[];
      if(prefs.capacity) cards.push('<div class="card"><h3>Available to live</h3><div class="hero-val num">'+esc(eligible?fmtAmt(sb.remainingSafePool):'Unavailable')+'</div><p class="c-muted">'+esc(eligible?'Estimated remaining safe pool · not a spending guarantee.':b.isPartialHistory?'Waiting for complete history.':state.filterAccount?'Select all accounts for a household estimate.':b.privacy?.hideIncome?'Income is hidden in this configuration.':!a.isPartialMonth?'Available only for the current partial month.':'Required balance or forecast evidence is missing.')+'</p><button class="pill" onclick="openWhyNumberSheet(\'safeToSpend\')">Calculation</button></div>');
      if(prefs.attention&&notices.length) cards.push('<div class="card" data-workspace-tone="'+(notices.length?'attention':'quiet')+'"><h3>Needs attention</h3><div>'+esc(notices.length?notices[0].title:'No current urgent notifications')+'</div><p class="c-muted">Loaded evidence · '+notices.length+' notification groups</p><button class="pill" onclick="openWorkspaceNotifications()">Open notifications</button></div>');
      return cards.length?'<div class="workspace-extra-grid">'+cards.join('')+'</div>':'';
    }

    // Workspace transaction presentation and safe, non-sensitive browser-local saved filters.
    function workspaceSavedViews() {
      let rows=state.workspaceSavedViews;
      if(!rows){try{rows=JSON.parse(localStorage.getItem('finora_workspace_views_v1')||'[]');}catch(e){rows=[];}}
      const chips=['all','expense','income','investment','transfer','review','unmapped','archived'];
      const scopes=['month','all','latest10'];
      return (Array.isArray(rows)?rows:[]).filter(x=>x&&chips.includes(x.chip)&&scopes.includes(x.scope)).slice(0,5).map(x=>({chip:x.chip,scope:x.scope}));
    }
    function writeWorkspaceSavedViews(rows) {
      state.workspaceSavedViews=rows;
      try{localStorage.setItem('finora_workspace_views_v1',JSON.stringify(rows));}catch(e){}
    }
    function openWorkspaceViews() {
      const rows=workspaceSavedViews();
      const labels={all:'All transactions',expense:'Expenses',income:'Income',investment:'Investments',transfer:'Transfers & bills',review:'Needs review',unmapped:'Unmapped',archived:'Archived'};
      const scope={month:'Selected period',all:'All loaded records',latest10:'Latest 10'};
      const list=rows.map((v,i)=>'<div class="workspace-config-row"><span>'+labels[v.chip]+' · '+scope[v.scope]+'</span><button class="pill" onclick="applyWorkspaceSavedView('+i+')">Open</button><button class="pill" onclick="removeWorkspaceSavedView('+i+')">Remove</button></div>').join('');
      openSheet('Saved views','<p class="c-muted">Save only the current transaction type shortcut and history scope. Account, date, merchant, category, search terms and amounts are not stored. Views use the current global account and reporting period.</p>'+(list||'<p>No saved views yet.</p>')+'<button class="pill active" onclick="saveWorkspaceView()">Save current view</button>');
    }
    function saveWorkspaceView() {
      const rows=workspaceSavedViews(), chip=state.ledgerQuickChip||'all', scope=state.ledgerScope||'month';
      if(!['all','expense','income','investment','transfer','review','unmapped','archived'].includes(chip)){showToast('warn','Choose a supported view','Save All, Expenses, Income, Investments, Transfers, Review, Unmapped or Archived.');return;}
      if(!['month','all','latest10'].includes(scope))return;
      writeWorkspaceSavedViews([{chip,scope},...rows.filter(x=>x.chip!==chip||x.scope!==scope)].slice(0,5));openWorkspaceViews();
    }
    function removeWorkspaceSavedView(i) {writeWorkspaceSavedViews(workspaceSavedViews().filter((x,j)=>j!==i));openWorkspaceViews();}
    function applyWorkspaceSavedView(i) {
      const view=workspaceSavedViews()[i];if(!view)return;
      closeSheet();resetDiscoveryLedger();state.ledgerQuickChip=view.chip;state.ledgerScope=view.scope;switchTab('ledger',true);
    }
    function setWorkspaceLedgerMode(mode) {state.workspaceLedgerMode=mode==='list'?'list':'table';updateLedgerListDom();}
    function setWorkspaceLedgerSort(sort) {state.workspaceLedgerSort=['newest','merchant','amount'].includes(sort)?sort:'newest';state.ledgerPage=1;updateLedgerListDom();}
    function workspaceEffectiveSort(rows,sort,masked){return sort==='merchant'?'merchant':sort==='amount'&&!masked&&new Set(rows.map(t=>t.currency||'INR')).size<=1?'amount':'newest';}
    function workspaceSortLedger(rows,sort,masked) {
      sort=workspaceEffectiveSort(rows,sort,masked);
      if(sort==='merchant')return rows.slice().sort((a,b)=>String(a.merchant||'').localeCompare(String(b.merchant||'')));
      if(sort==='amount'&&!masked)return rows.slice().sort((a,b)=>Math.abs(Number(b.signedAmount)||0)-Math.abs(Number(a.signedAmount)||0));
      return rows;
    }
    function renderWorkspaceLedgerTable(rows) {
      if(!rows.length)return '';
      const html=rows.map(t=>{
        const cls=t.txnType==='income'||t.txnType==='refund'?'c-income':t.txnType==='investment'?'c-invest':t.txnType==='transfer'||t.txnType==='card_payment'?'c-transfer':'c-expense';
        const id=escJsAttr(t.transactionId);
        const status=isDuplicateOrRejectedTxn(t)?'Archived':isPendingReviewTxn(t)?'Needs review':t.isUnmappedAccount?'Unmapped':(t.reviewStatus||'Recorded');
        return '<tr><td>'+esc(t.date||'')+'</td><td><button type="button" onclick="openTxnDetailSheet(\''+id+'\')">'+esc(t.merchant||'Unknown')+'</button></td><td>'+esc(t.category||'')+'</td><td>'+esc(t.accountLabel||'')+'</td><td>'+esc(status)+'</td><td class="workspace-amount"><button type="button" class="'+cls+'" onclick="openTxnWhySheet(\''+id+'\',event)">'+esc(fmtAmt(t.signedAmount,t.currency))+'</button></td></tr>';
      }).join('');
      return '<div class="workspace-table-desktop workspace-table-wrap"><table class="workspace-table" aria-label="Transactions in current scope"><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th>Account</th><th>Status</th><th class="workspace-amount">Amount</th></tr></thead><tbody>'+html+'</tbody></table></div>';
    }

    function openWorkspaceWatchlist() {
      const b=state.bootstrap||{},a=getActiveAnalytics();
      const cats=(b.metadata?.categories||[]).filter(c=>typeof c==='string');
      const chosen=(state.workspaceWatchlist||[]).filter(c=>cats.includes(c));
      const rows=discoveryRows(b,state.period,state.viewMode,state.filterAccount);
      const html=chosen.map(c=>{
        const matches=rows.filter(t=>String(t.category||'')===c&&isClientOperatingConsumption(t)&&Number(t.signedAmount)<0);
        const totals=new Map();matches.forEach(t=>{const cur=t.currency||'INR';totals.set(cur,(totals.get(cur)||0)+Math.abs(Number(t.signedAmount)||0));});
        const totalLabel=Array.from(totals.entries()).map(([cur,total])=>{try{return fmtAmt(total,cur);}catch(e){return 'Unavailable';}}).join(' · ')||'No recorded charges';
        return '<div class="workspace-config-row"><span>'+esc(c)+'<small class="c-muted" style="display:block">'+matches.length+' recorded charges</small></span><strong>'+esc(totalLabel)+'</strong><button class="pill" onclick="removeWorkspaceWatch(\''+escJsAttr(c)+'\')">Remove</button></div>';
      }).join('');
      openSheet('Category watchlist','<p class="c-muted">Selected period and account · gross recorded consumption, before refunds. Session-only watchlist; no budget limits or automated notifications.'+(b.isPartialHistory?' History incomplete.':'')+'</p>'+(a?html:'<p>Scope unavailable.</p>')+'<label class="field-label" for="workspaceWatchCategory">Choose category</label><select id="workspaceWatchCategory">'+cats.filter(c=>!chosen.includes(c)).map(c=>'<option value="'+escAttr(c)+'">'+esc(c)+'</option>').join('')+'</select><button class="pill" onclick="addWorkspaceWatch()">Watch category</button>');
    }
    function addWorkspaceWatch(){const el=document.getElementById('workspaceWatchCategory');if(!el||!el.value)return;state.workspaceWatchlist=[...new Set([...(state.workspaceWatchlist||[]),el.value])].slice(0,8);openWorkspaceWatchlist();}
    function removeWorkspaceWatch(c){state.workspaceWatchlist=(state.workspaceWatchlist||[]).filter(x=>x!==c);openWorkspaceWatchlist();}
    function reuseWorkspaceEntrySetup(){
      const t=state.workspaceLastEntrySetup;if(!t||state.masked||state.bootstrap?.privacy?.hideIncome)return;
      [['cType',t.txnType],['cCategory',t.category],['cAccount',t.accountCode]].forEach(([id,value])=>{const el=document.getElementById(id);if(el&&Array.from(el.options||[]).some(o=>o.value===value))el.value=value;});
    }

    function workspaceParseCsv(text) {
      if(typeof text!=='string'||text.length>2000000)throw Error('File exceeds the preview limit.');
      const rows=[];let row=[],field='',quoted=false,closed=false;
      const finishField=()=>{row.push(field);field='';closed=false;};
      const finishRow=()=>{finishField();if(row.some(v=>v.trim()!==''))rows.push(row);row=[];if(rows.length>10001)throw Error('Preview supports up to 10,000 rows.');};
      for(let i=0;i<text.length;i++){
        const c=text[i];
        if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
        if(c===','){finishField();continue;}
        if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;finishRow();continue;}
        if(closed)throw Error('Unexpected characters after a quoted field.');
        if(c==='"'){if(field)throw Error('Unexpected quote.');quoted=true;}else field+=c;
      }
      if(quoted)throw Error('Unclosed quoted field.');
      if(row.length||field||closed)finishRow();
      return rows;
    }
    function workspaceStatementPreview(text) {
      const rows=workspaceParseCsv(text.replace(/^\uFEFF/,''));
      if(!rows.length)throw Error('Empty CSV.');
      const header=rows.shift().map(x=>x.trim().toLowerCase());
      const keys=['date','description','amount','currency'];
      if(header.length!==keys.length||!keys.every(k=>header.includes(k)))throw Error('Use exactly date, description, amount, currency columns.');
      const idx=Object.fromEntries(keys.map(k=>[k,header.indexOf(k)]));
      let valid=0,invalid=0,duplicates=0;const seen=new Set(),currencies=new Set();
      rows.forEach(row=>{
        const date=(row[idx.date]||'').trim(),description=(row[idx.description]||'').trim(),amount=(row[idx.amount]||'').trim(),currency=(row[idx.currency]||'').trim().toUpperCase();
        const timestamp=Date.parse(date+'T00:00:00Z');
        const dateOk=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(timestamp)&&new Date(timestamp).toISOString().slice(0,10)===date;
        if(row.length!==header.length||!dateOk||!description||!/^[-+]?\d+(?:\.\d{1,2})?$/.test(amount)||!Number.isFinite(Number(amount))||Number(amount)===0||!/^[A-Z]{3}$/.test(currency)){invalid++;return;}
        valid++;currencies.add(currency);
        const fingerprint=JSON.stringify([date,description.toLowerCase(),Number(amount),currency]);
        if(seen.has(fingerprint))duplicates++;else seen.add(fingerprint);
      });
      return {total:rows.length,valid,invalid,duplicates,currencies:Array.from(currencies).sort()};
    }
    function openWorkspaceStatementPreview() {
      openSheet('Local statement preview','<p>Inspect a normalized CSV before any future ingestion. Nothing is uploaded, saved, sent to AI or written to the ledger. This is not bank-format detection, reconciliation or import.</p><p class="c-muted">Exact columns: date, description, amount, currency. ISO date YYYY-MM-DD, signed decimal amount (no separators), three-letter currency. Up to 2 MB / 10,000 records.</p><input type="file" id="workspaceStatementFile" accept=".csv,text/csv" aria-label="Choose normalized CSV"><button class="pill" type="button" onclick="previewWorkspaceStatement()">Validate locally</button><div id="workspaceStatementResult" role="status" aria-live="polite"></div>');
    }
    async function previewWorkspaceStatement() {
      const input=document.getElementById('workspaceStatementFile'),result=document.getElementById('workspaceStatementResult');
      const file=input&&input.files&&input.files[0];if(!file||!result)return;
      if(file.size>2000000){result.textContent='File exceeds 2 MB.';return;}
      try{
        const summary=workspaceStatementPreview(await file.text());
        if(document.getElementById('workspaceStatementResult')!==result)return;
        result.textContent=summary.total+' records · '+summary.valid+' structurally valid · '+summary.invalid+' invalid · '+summary.duplicates+' repeated rows within this file. Currency codes: '+(summary.currencies.join(', ')||'None')+'. No comparison with ledger performed; no transactions imported.';
      }catch(e){result.textContent='Preview rejected: '+e.message;}
      finally{input.value='';}
    }

