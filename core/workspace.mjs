import {postVoucher, requireMinorUnits, addMinorUnits} from './ledger.mjs';
import {createSchedule, evaluateCommissions, scaledRate} from './sales.mjs';
import {mergeFields} from './sync.mjs';

export const stages = ['New', 'Contacted', 'Follow-up', 'Negotiation', 'Won', 'Lost'];
export const modules = {
  leads: {name:'Leads', fields:{name:'Name',phone:'Phone',email:'Email',source:'Source',budget:'Budget',
    interest:'Interest',assigned:'Assigned agent',stage:'Stage',notes:'Notes',cnic:'CNIC'}},
  clients:{name:'Clients',fields:{name:'Name',phone:'Phone',email:'Email',address:'Address',notes:'Notes',cnic:'CNIC'}},
  inventory:{name:'Inventory',fields:{name:'Plot / item',category:'Category',size:'Size',price:'Price',
    location:'Location',project:'Project',status:'Status',description:'Description',dealer:'Dealer',customerName:'Customer name',customerPhone:'Customer phone',quantity:'Quantity',reorder:'Reorder level',cover:'Cover image'}},
  dealers:{name:'Dealers',fields:{name:'Name',phone:'Phone',email:'Email',cnic:'CNIC',area:'Area',rate:'Commission %',cover:'Photo'}},
  followups:{name:'Follow-ups',fields:{name:'Subject',lead:'Lead',assigned:'Assigned agent',due:'Due date',status:'Status',notes:'Notes'}},
  tasks:{name:'Tasks',fields:{name:'Task',assigned:'Assignee',due:'Due date',status:'Status',notes:'Notes'}},
  suppliers:{name:'Suppliers',fields:{name:'Name',phone:'Phone',email:'Email',area:'Area',notes:'Notes'}},
  documents:{name:'Documents',fields:{name:'Name',client:'Client',item:'Item',attachment:'File',notes:'Notes'}},
  templates:{name:'Templates',fields:{name:'Template name',body:'Template body'}},
  staff:{name:'Staff',fields:{name:'Name',email:'Email',phone:'Phone',salary:'Monthly salary',notes:'Notes'}},
  attendance:{name:'Attendance',fields:{name:'Entry',employee:'Staff',due:'Date',status:'Status',notes:'Notes'}},
  budgets:{name:'Budgets',fields:{name:'Budget',account:'Account',due:'Period start',amount:'Amount'}},
  tickets:{name:'Support',fields:{name:'Subject',notes:'Message',status:'Status'}},
  booking:{name:'Bookings'}, payments:{name:'Receipts'}, commissions:{name:'Commissions'},
  accounts:{name:'Accounts'}, vouchers:{name:'Vouchers'}, alerts:{name:'Alerts'},
  expenses:{name:'Expenses'}, purchases:{name:'Purchase orders'}, stock:{name:'Stock movements'},
  payroll:{name:'Salary & advances'}, reportViews:{name:'Saved reports'}, approvals:{name:'Approvals'},
  billing:{name:'Subscription'}, members:{name:'Users'}, audit:{name:'Activity log'},
};

const finance = new Set(['accounts','vouchers','budgets','commissions','audit','members','expenses','purchases','payroll','approvals']);
const advancedModules = new Set(['booking','payments','commissions','accounts','vouchers','finance','expenses',
  'purchases','payroll','budgets','approvals','alerts','reportViews','staff','attendance','audit']);

export function planAllows(plan,section) {
  return !['Basic','Trial'].includes(plan) || !advancedModules.has(section);
}

const managerOnly = new Set(['staff','attendance','alerts','billing']);
const agentView = new Set(['inventory','leads','clients','booking','payments','followups','tasks','documents','tickets']);
const agentWrite = new Set(['leads','clients','booking','followups','tasks','documents','tickets']);
const defaults = [
  ['cash','Cash','Asset'], ['bank','Bank','Asset'], ['jazzcash','JazzCash','Asset'],
  ['easypaisa','Easypaisa','Asset'], ['ar','Client receivables','Asset'],
  ['ap','Payables','Liability'], ['sales','Sales income','Income'],
  ['commPay','Commission payable','Liability'], ['commExp','Commission expense','Expense'],
  ['expense','Operating expenses','Expense'], ['equity','Owner equity','Equity'],
  ['stockAsset','Stock on hand','Asset'], ['staffAdvance','Staff advances','Asset'],
  ['salaryExpense','Salaries','Expense'], ['lateIncome','Late fee income','Income'],
  ['clawbackAr','Dealer recoveries','Asset'], ['taxPay','Tax withheld payable','Liability']
];

export function permitted(actor, section, action) {
  if (!actor || actor.disabled) return false;
  if (actor.role === 'Owner' || actor.role === 'Admin') return true;
  if (section==='approvals'&&actor.role==='Sales Agent') return action==='view';
  if (action === 'export') return false;
  if (action === 'delete' || action === 'approve') return false;
  if (actor.role === 'Viewer') return action === 'view' && !finance.has(section) && !managerOnly.has(section);
  if (actor.role === 'Accountant') {
    if (action === 'add') return ['payments','expenses','vouchers'].includes(section);
    return action === 'view' && !managerOnly.has(section) && section !== 'members';
  }
  if (actor.role === 'Manager') return !finance.has(section) && !managerOnly.has(section) &&
    (action === 'view' || !['payments','commissions'].includes(section));
  if (actor.role === 'Sales Agent') return action === 'view' ? agentView.has(section) : agentWrite.has(section);
  if (actor.role === 'Dealer') return action === 'view' && ['inventory','clients','booking','commissions'].includes(section);
  if (actor.role === 'Client') return action === 'view' && ['booking','payments'].includes(section);
  return false;
}

export function createWorkspace(companyId, name, now) {
  return {
    companyId, name, currency:'PKR', revision:0, changedAt:now,
    accounts:defaults.map(([id,name,type]) => ({id,name,type})),
    closedYears:[], closedMonths:[], vouchers:[], audit:[], conflicts:[], operations:{},
    collections:{}, bookings:[], payments:[], commissions:[], expenses:[],purchases:[],stock:[],payroll:[],approvals:[], themes:{}, settings:{discountThreshold:10},
    subscription:{plan:'Pro',expires:null}, mail:[]
  };
}

function privileged(actor) {
  return actor.role === 'Admin' || actor.role === 'Owner';
}

function active(collection, id) {
  return (collection ?? []).find(row => row.id === id && !row.deletedAt);
}

function numeric(value, label) {
  return requireMinorUnits(value, label);
}

function log(state, actor, now, action, section, before, after) {
  state.audit.push({at:now, actorId:actor.id, companyId:state.companyId, action, section, before, after});
}

function getOwn(actor, record) {
  return record.createdBy === actor.id || record.values?.assigned === actor.id;
}

function visible(actor, section, record, state) {
  if (actor.role==='Sales Agent'&&section==='approvals') return record.requestedBy===actor.id;
  if (actor.role === 'Sales Agent' && ['leads','clients','booking','payments','followups','tasks','documents','tickets'].includes(section)) {
    if (section === 'payments') return state.bookings.some(booking => booking.id === record.booking && getOwn(actor, booking));
    return getOwn(actor, record);
  }
  if (actor.role === 'Client') {
    if (!actor.clientId) return false;
    if (section === 'payments') return state.bookings.some(booking => booking.id === record.booking && booking.client === actor.clientId);
    return record.client === actor.clientId;
  }
  if (actor.role === 'Dealer') {
    if (!actor.dealerId) return false;
    if (section === 'clients') return state.bookings.some(booking => booking.dealer === actor.dealerId && booking.client === record.id);
    return (record.dealer || record.values?.dealer || record.payeeId) === actor.dealerId;
  }
  return true;
}

export function workspaceView(state, actor) {
  const copy = {
    companyId:state.companyId,name:state.name,currency:state.currency,revision:state.revision,
    changedAt:state.changedAt,collections:{},bookings:[],payments:[],commissions:[],accounts:[],
    vouchers:[],expenses:[],purchases:[],stock:[],payroll:[],approvals:[],closedYears:[],closedMonths:[],audit:[],conflicts:[],operations:{},
    themes:{[actor.id]:state.themes[actor.id]},settings:{discountThreshold:state.settings.discountThreshold},
    subscription:actor.role==='Owner'?state.subscription:{plan:state.subscription.plan,expires:state.subscription.expires}
  };
  for (const [section, rows] of Object.entries(state.collections)) {
    if (planAllows(state.subscription.plan,section)&&permitted(actor, section, 'view')) copy.collections[section] = rows.filter(row => visible(actor, section, row, state));
  }
  if (actor.role === 'Dealer') {
    if (copy.collections.clients) copy.collections.clients = copy.collections.clients.map(row=>({
      id:row.id,deletedAt:row.deletedAt,values:{name:row.values.name}
    }));
    if (copy.collections.inventory) copy.collections.inventory = copy.collections.inventory.map(row=>{
      const {customerName,customerPhone,...values}=row.values;
      const {customerName: nameClock,customerPhone: phoneClock,...fieldClocks}=row.fieldClocks ?? {};
      return {...row,values,fieldClocks};
    });
  }
  for (const [section,key] of [['booking','bookings'],['payments','payments'],['commissions','commissions'],
    ['accounts','accounts'],['vouchers','vouchers'],['audit','audit'],['expenses','expenses'],['purchases','purchases'],['stock','stock'],['payroll','payroll'],['approvals','approvals']]) {
    if (planAllows(state.subscription.plan,section)&&permitted(actor,section,'view')) copy[key] = (state[key] ?? []).filter(row => visible(actor,section,row,state));
  }
  if (planAllows(state.subscription.plan,'vouchers')&&permitted(actor,'vouchers','view')) {
    copy.manualVoucherIds = state.manualVoucherIds ?? [];
    copy.closedYears = state.closedYears;
    copy.closedMonths = state.closedMonths;
  }
  copy.reportViews=planAllows(state.subscription.plan,'reportViews')?(state.reportViews?.[actor.id]??[]):[];
  if (actor.role === 'Client' && actor.clientId) {
    const client = active(state.collections.clients,actor.clientId);
    if (client) copy.collections.clients = [{...client,values:{name:client.values.name}}];
  }
  if (['Client','Sales Agent'].includes(actor.role)) {
    const itemIds = new Set(copy.bookings.map(row=>row.item));
    if (actor.role === 'Client') copy.collections.inventory = (state.collections.inventory??[])
      .filter(row=>itemIds.has(row.id)).map(row=>({...row,values:{name:row.values.name}}));
  }
  if (state.settings.logo) copy.settings.logo = state.settings.logo;
  copy.settings.logoVisible = state.settings.logoVisible !== false;
  if (privileged(actor)) {
    copy.conflicts = state.conflicts;
    if(planAllows(state.subscription.plan,'alerts')) copy.mail = state.mail ?? [];
    copy.settings = state.settings;
  }
  return copy;
}

function textField(value, key) {
  if (typeof value !== 'string' || value.length > (['attachment','cover'].includes(key) ? 450000 : 4000)) {
    throw new Error('Invalid ' + key);
  }
  if (['attachment','cover'].includes(key) && value &&
      !/^data:(image\/jpeg|image\/png|image\/webp|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    throw new Error('Invalid attachment type');
  }
  return value;
}

function recordCommand(state, actor, cmd, now) {
  const definition = modules[cmd.section];
  if (!definition?.fields) throw new Error('Unknown section');
  const rows = state.collections[cmd.section] ?? (state.collections[cmd.section] = []);
  const index = rows.findIndex(row => row.id === cmd.recordId);
  const before = rows[index];
  const action = cmd.type === 'delete' ? 'delete' : cmd.type === 'restore' ? 'approve' : before ? 'edit' : 'add';
  if (!permitted(actor,cmd.section,action) || (before && !visible(actor,cmd.section,before,state))) {
    throw new Error('Record permission denied');
  }
  if (cmd.type === 'delete' || cmd.type === 'restore') {
    if (!before || Boolean(before.deletedAt) !== (cmd.type === 'restore')) throw new Error('Record not found');
    if (cmd.type === 'restore' && now - before.deletedAt > 30 * 86400000) throw new Error('Restore period expired');
    if (state.bookings.some(booking => !booking.cancelledAt && (booking.item === before.id || booking.client === before.id))) {
      throw new Error('Record is linked to an active booking');
    }
    rows[index] = {...before, version:before.version + 1, updatedAt:now,
      deletedAt:cmd.type === 'delete' ? now : null, deviceId:cmd.deviceId};
    log(state,actor,now,cmd.type,cmd.section,before,rows[index]);
    return;
  }
  const fields = new Set(Object.keys(definition.fields));
  const patch = {};
  for (const [key,value] of Object.entries(cmd.patch ?? {})) {
    if (!fields.has(key)) throw new Error('Unknown record field');
    patch[key] = textField(value,key);
    if (key==='email'&&value&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) throw new Error('Invalid email address');
    if (['quantity','reorder'].includes(key)&&value&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value)))) {
      throw new Error('Enter a nonnegative whole quantity');
    }
    if (['price','budget','amount','salary'].includes(key)&&value&&
        (!/^\d+(\.\d{1,2})?$/.test(value)||!Number.isSafeInteger(Math.round(Number(value)*100)))) {
      throw new Error('Invalid monetary value');
    }
    if (key==='rate'&&value&&(!/^\d+(\.\d{1,2})?$/.test(value)||Number(value)>100)) throw new Error('Invalid commission rate');

  }
  if (cmd.section === 'inventory') {
    if (!before && patch.status===undefined) patch.status='Available';
    if (patch.status!==undefined&&!['Available','On Hold','Booked','Sold'].includes(patch.status)) throw new Error('Invalid inventory status');
    const current = before?.values.status;
    if ((['Booked','Sold'].includes(patch.status) && patch.status !== current) ||
        (['Booked','Sold'].includes(current) && patch.status !== undefined && patch.status !== current)) {
      throw new Error('Bookings control this inventory status');
    }
  }
  if (cmd.section === 'leads' && !before && !patch.stage) patch.stage='New';
  if (cmd.section === 'leads' && patch.stage && !stages.includes(patch.stage)) throw new Error('Invalid lead stage');
  if (actor.role === 'Sales Agent' && patch.assigned && patch.assigned !== actor.id) throw new Error('Cannot assign to another user');
  if (!before && (!patch.name || !patch.name.trim())) throw new Error('Name is required');
  if (patch.name !== undefined && !patch.name.trim()) throw new Error('Name is required');

  if (['leads','clients'].includes(cmd.section)) {
    for (const key of ['phone','cnic']) {
      const normalized = patch[key]?.replace(/\D/g,'');
      if (normalized && rows.some(row => row.id !== cmd.recordId && !row.deletedAt &&
        row.values[key]?.replace(/\D/g,'') === normalized)) throw new Error('Duplicate ' + key);
    }
  }

  const draft = before ?? {id:cmd.recordId,companyId:state.companyId,version:0,values:{},
    fieldClocks:{},createdAt:now,updatedAt:0,createdBy:actor.id,deletedAt:null};
  const result = mergeFields(draft,{id:cmd.id,recordId:cmd.recordId,companyId:state.companyId,
    baseVersion:cmd.baseVersion,at:Math.min(cmd.at,now),deviceId:cmd.deviceId,patch},fields);
  if (index === -1) rows.push(result.record);
  else rows[index] = result.record;
  if (result.conflict) state.conflicts.push(result.conflict);
  log(state,actor,now,action,cmd.section,before ?? null,result.record);
}

function ledger(state, actor, cmd, now, type, lines, suffix = '', reversalOf = null) {
  const posted = postVoucher(state,{id:cmd.id + suffix,date:cmd.date,type,lines,memo:cmd.memo,reversalOf},
    {...actor, role:'Owner'},new Date(now).toISOString());
  state.vouchers = posted.vouchers;
  state.audit = posted.audit;
}

function twoLines(debit, credit, amount) {
  return [{accountId:debit,debit:amount,credit:0},{accountId:credit,debit:0,credit:amount}];
}

function setItemStatus(state, item, status, cmd, now) {
  item.values = {...item.values,status};
  item.version++;
  item.updatedAt = now;
  item.deviceId = cmd.deviceId;
  item.fieldClocks = {...item.fieldClocks,status:{at:now,deviceId:cmd.deviceId,id:cmd.id}};
}

function checkCash(id) {
  if (!['cash','bank','jazzcash','easypaisa'].includes(id)) throw new Error('Invalid cash or bank account');
}

function commissionRefresh(state, booking) {
  if (!booking.rule) return;
  const feesPaid=scheduleBalances(booking).reduce((total,row)=>total+Math.max(0,row.paid-row.amount),0);
  for (const result of evaluateCommissions({net:booking.net,paid:booking.paid-feesPaid,rule:booking.rule})) {
    const id = booking.id + ':' + result.payeeId;
    const old = state.commissions.find(row => row.id === id);
    if (old) old.eligible = result.eligible;
    else state.commissions.push({...result,id,booking:booking.id,paid:0,status:'Pending'});
  }
}

function book(state,actor,cmd,now,discountApproved=false) {
  if (!permitted(actor,'booking','add')) throw new Error('Booking permission denied');
  const item = active(state.collections.inventory,cmd.item);
  const client = active(state.collections.clients,cmd.client);
  if (!item || !client || !visible(actor,'clients',client,state) || item.values.status !== 'Available') {
    throw new Error('Select an available item and an accessible client');
  }
  const price = numeric(cmd.price,'Sale price');
  const discount = numeric(cmd.discount,'Discount');
  const threshold = state.settings.discountThreshold ?? 10;
  if (!privileged(actor) && !discountApproved && discount > scaledRate(price,threshold*100,0)) {
    const trial=JSON.parse(JSON.stringify(state));
    book(trial,actor,cmd,now,true);
    const row={id:cmd.id,request:cmd,requestedBy:actor.id,status:'Pending',kind:'Discount',at:now};
    (state.approvals??=[]).push(row);
    log(state,actor,now,'request','approvals',null,row);
    return;
  }
  const net = numeric(price - discount,'Net sale');
  const token = numeric(cmd.token,'Token');
  if (!net || token > net) throw new Error('Invalid booking amounts');
  const dealerId = cmd.dealer || item.values.dealer || '';
  const dealer = dealerId ? active(state.collections.dealers,dealerId) : null;
  if (dealerId && !dealer) throw new Error('Dealer does not exist');
  const schedule = net === token ? [] : createSchedule(net - token,cmd.count,cmd.firstDue,cmd.frequency);
  const booking = {id:cmd.id,client:cmd.client,item:cmd.item,price,discount,net,token,paid:token,
    dealer:dealer?.id ?? '',schedule,date:cmd.date,createdAt:now,createdBy:actor.id,cancelledAt:null};
  const rule = state.settings.commissionRule;
  if (dealer) {
    const rate = dealer.values.rate ? Math.round(Number(dealer.values.rate) * 100) : null;
    booking.rule = {trigger:rule?.trigger ?? {type:'booking'},levels:[{payeeId:dealer.id,
      ...(rate === null ? rule?.dealer ?? {type:'percentage',rate:0} : {type:'percentage',rate})},
      ...(rule?.levels ?? [])]};
  }
  ledger(state,actor,cmd,now,'Journal',twoLines('ar','sales',net));
  if (token) {
    checkCash(cmd.cash);
    ledger(state,actor,cmd,now,'Receipt',twoLines(cmd.cash,'ar',token),':token');
    state.payments.push({id:cmd.id + ':token',booking:cmd.id,amount:token,date:cmd.date,account:cmd.cash});
  }
  setItemStatus(state,item,token === net ? 'Sold' : 'Booked',cmd,now);
  state.bookings.push(booking);
  commissionRefresh(state,booking);
  log(state,actor,now,'add','booking',null,booking);
}

function receipt(state,actor,cmd,now) {
  if (!permitted(actor,'payments','add')) throw new Error('Receipt permission denied');
  const booking = state.bookings.find(row => row.id === cmd.booking && !row.cancelledAt);
  const amount = numeric(cmd.amount,'Receipt amount');
  if (!booking || !amount || amount > bookingBalance(booking)) throw new Error('Receipt exceeds open balance or booking is closed');
  checkCash(cmd.cash);
  ledger(state,actor,cmd,now,'Receipt',twoLines(cmd.cash,'ar',amount));
  const before = {...booking};
  booking.paid = addMinorUnits(booking.paid,amount);
  const payment = {id:cmd.id,booking:booking.id,account:cmd.cash,amount,date:cmd.date};
  state.payments.push(payment);
  const item = active(state.collections.inventory,booking.item);
  if (item && bookingBalance(booking) === 0) setItemStatus(state,item,'Sold',cmd,now);
  commissionRefresh(state,booking);
  log(state,actor,now,'receipt','booking',before,booking);
}

function commissionAction(state,actor,cmd,now) {
  if (!privileged(actor)) throw new Error('Commission permission denied');
  const row = state.commissions.find(entry => entry.id === cmd.commission);
  if (!row || !row.eligible || !row.amount) throw new Error('Commission is not eligible');
  const before = {...row};
  if (cmd.type === 'approveCommission') {
    if (row.status !== 'Pending') throw new Error('Commission is already approved');
    ledger(state,actor,cmd,now,'Journal',twoLines('commExp','commPay',row.amount));
    row.status = 'Approved';
  } else {
    const amount = numeric(cmd.amount,'Payout');
    if (row.status !== 'Approved' || !amount || amount > row.amount - row.paid) throw new Error('Invalid commission payout');
    checkCash(cmd.cash);
    ledger(state,actor,cmd,now,'Payment',twoLines('commPay',cmd.cash,amount));
    row.paid += amount;
    if (row.paid === row.amount) row.status = 'Paid';
  }
  log(state,actor,now,cmd.type,'commissions',before,row);
}

function lateFeeAction(state,actor,cmd,now) {
  if (!privileged(actor)) throw new Error('Late fee permission denied');
  const booking=state.bookings.find(row=>row.id===cmd.booking&&!row.cancelledAt);
  const rule=state.settings.lateFee;
  const past=scheduleBalances(booking??{schedule:[],net:0,paid:0})
    .filter(row=>row.balance&& !row.fee && Date.parse(cmd.date)-Date.parse(row.due)>=(rule?.days??1)*86400000);
  if(!booking||!rule?.amount||!past.length) throw new Error('No installment qualifies for a late fee');
  const amount=numeric(rule.amount*past.length,'Late fees');
  addMinorUnits(bookingGross(booking),amount);
  ledger(state,actor,cmd,now,'Journal',twoLines('ar','lateIncome',amount));
  const before={...booking,schedule:booking.schedule.map(row=>({...row}))};
  for(const row of booking.schedule) if(past.some(due=>due.index===row.index)) {row.fee=rule.amount;row.feeDate=cmd.date;}
  log(state,actor,now,'late fee','booking',before,booking);
}

function transfer(state,actor,cmd,now) {
  if (!privileged(actor)) throw new Error('Transfer needs owner or admin approval');
  const booking=state.bookings.find(row=>row.id===cmd.booking&&!row.cancelledAt);
  const client=active(state.collections.clients,cmd.client);
  if (!booking||!client||booking.client===client.id) throw new Error('Select a different client and an active booking');
  const before={...booking};
  booking.client=client.id;
  log(state,actor,now,'transfer','booking',before,booking);
}

function expenseAction(state,actor,cmd,now) {
  if (!permitted(actor,'expenses','add')) throw new Error('Expense permission denied');
  const amount=numeric(cmd.amount,'Expense');
  const tax=numeric(cmd.tax ?? 0,'Withholding');
  const name=textField(cmd.name,'name');
  const category=textField(cmd.category,'category');
  if (!name.trim()||!category.trim()||!amount||tax>amount) throw new Error('Invalid expense');
  if (cmd.account!=='ap') checkCash(cmd.account);
  if (cmd.account==='ap'&&!active(state.collections.suppliers,cmd.supplier)) throw new Error('Select a supplier for a payable');
  const lines=[{accountId:'expense',debit:amount,credit:0}];
  if (amount>tax) lines.push({accountId:cmd.account,debit:0,credit:amount-tax});
  if (tax) lines.push({accountId:'taxPay',debit:0,credit:tax});
  ledger(state,actor,cmd,now,cmd.account==='ap'?'Journal':'Payment',lines);
  const row={id:cmd.id,name,category,amount,tax,account:cmd.account,date:cmd.date,supplier:cmd.supplier??'',
    attachment:textField(cmd.attachment??'','attachment')};
  (state.expenses??=[]).push(row);
  log(state,actor,now,'add','expenses',null,row);
}

function stockAction(state,actor,cmd,now) {
  if (!permitted(actor,'inventory','edit')) throw new Error('Inventory permission denied');
  if (!Number.isSafeInteger(cmd.quantity)||cmd.quantity===0) throw new Error('Enter a nonzero whole quantity');
  const item=active(state.collections.inventory,cmd.item);
  if(!item) throw new Error('Inventory item is unavailable');
  const current=Number(item.values.quantity||0);
  const next=current+cmd.quantity;
  if(!Number.isSafeInteger(next)||next<0) throw new Error('Stock cannot go below zero');
  const before={...item,values:{...item.values}};
  item.values.quantity=String(next);
  item.version++;
  item.updatedAt=now;
  item.deviceId=cmd.deviceId;
  item.fieldClocks.quantity={at:now,deviceId:cmd.deviceId,id:cmd.id};
  const entry={id:cmd.id,item:cmd.item,date:cmd.date,quantity:cmd.quantity,balance:next,memo:textField(cmd.memo??'','memo')};
  (state.stock??=[]).push(entry);
  log(state,actor,now,'adjust','inventory',before,item);
}

function purchaseAction(state,actor,cmd,now) {
  if (!privileged(actor)) throw new Error('Purchase permission denied');
  state.purchases??=[];
  const purchase=state.purchases.find(row=>row.id===cmd.purchase);
  if(cmd.type==='purchase') {
    const item=active(state.collections.inventory,cmd.item);
    const supplier=active(state.collections.suppliers,cmd.supplier);
    const unitCost=numeric(cmd.unitCost,'Unit cost');
    if(!item||!supplier||!unitCost||!Number.isSafeInteger(cmd.quantity)||cmd.quantity<1) throw new Error('Invalid purchase order');
    const amount=numeric(unitCost*cmd.quantity,'Order total');
    state.purchases.push({id:cmd.id,item:item.id,supplier:supplier.id,quantity:cmd.quantity,unitCost,amount,paid:0,
      date:cmd.date,status:'Ordered'});
    log(state,actor,now,'order','purchases',null,state.purchases.at(-1));
    return;
  }
  if(!purchase) throw new Error('Order unavailable');
  const before={...purchase};
  if(cmd.type==='receivePurchase') {
    if(purchase.status!=='Ordered') throw new Error('Order was already received');
    ledger(state,actor,cmd,now,'Journal',twoLines('stockAsset','ap',purchase.amount));
    stockAction(state,actor,{...cmd,item:purchase.item,quantity:purchase.quantity,memo:'Purchase order '+purchase.id},now);
    purchase.status='Received';
    purchase.receivedDate=cmd.date;
  } else {
    const amount=numeric(cmd.amount,'Supplier payment');
    if(purchase.status==='Ordered'||!amount||amount>purchase.amount-purchase.paid) throw new Error('Invalid supplier payment');
    checkCash(cmd.cash);
    ledger(state,actor,cmd,now,'Payment',twoLines('ap',cmd.cash,amount));
    purchase.paid+=amount;
    if(purchase.paid===purchase.amount) purchase.status='Paid';
  }
  log(state,actor,now,cmd.type,'purchases',before,purchase);
}

function payrollAction(state,actor,cmd,now) {
  if(!privileged(actor)||!active(state.collections.staff,cmd.employee)) throw new Error('Staff payment unavailable');
  const amount=numeric(cmd.amount,'Staff payment');
  if(!amount||!['Salary','Advance','Recovery'].includes(cmd.kind)) throw new Error('Invalid staff payment');
  checkCash(cmd.cash);
  const lines=cmd.kind==='Recovery'?twoLines(cmd.cash,'staffAdvance',amount):
    twoLines(cmd.kind==='Advance'?'staffAdvance':'salaryExpense',cmd.cash,amount);
  if(cmd.kind==='Recovery'){
    const due=(state.payroll??[]).filter(row=>row.employee===cmd.employee).reduce((sum,row)=>
      sum+(row.kind==='Advance'?row.amount:row.kind==='Recovery'?-row.amount:0),0);
    if(amount>due) throw new Error('Recovery exceeds outstanding staff advances');
  }
  ledger(state,actor,cmd,now,cmd.kind==='Recovery'?'Receipt':'Payment',lines);
  const row={id:cmd.id,employee:cmd.employee,kind:cmd.kind,amount,date:cmd.date,cash:cmd.cash};
  (state.payroll??=[]).push(row);
  log(state,actor,now,'post','payroll',null,row);
}

function cancel(state,actor,cmd,now) {
  if (!privileged(actor)) throw new Error('Cancellation needs owner or admin approval');
  const booking = state.bookings.find(row => row.id === cmd.booking && !row.cancelledAt);
  if (!booking) throw new Error('Booking is unavailable');
  const commissions = state.commissions.filter(row => row.booking === booking.id);
  const deduction = numeric(cmd.deduction,'Cancellation deduction');
  if (deduction > booking.paid) throw new Error('Deduction exceeds payment received');
  const refund = booking.paid - deduction;
  checkCash(cmd.cash);
  const lines = [{accountId:'sales',debit:booking.net,credit:0}];
  const remaining=bookingBalance(booking);
  const fees=bookingGross(booking)-booking.net;
  if (fees) lines.push({accountId:'lateIncome',debit:fees,credit:0});
  if (remaining) lines.push({accountId:'ar',debit:0,credit:remaining});
  if (refund) lines.push({accountId:cmd.cash,debit:0,credit:refund});
  if (deduction) lines.push({accountId:'sales',debit:0,credit:deduction});
  ledger(state,actor,cmd,now,'Journal',lines);
  for (const [index,row] of commissions.entries()) {
    if (row.status === 'Approved' || row.status === 'Paid') {
      const clawback=[{accountId:'commExp',debit:0,credit:row.amount}];
      if (row.amount>row.paid) clawback.push({accountId:'commPay',debit:row.amount-row.paid,credit:0});
      if (row.paid) clawback.push({accountId:'clawbackAr',debit:row.paid,credit:0});
      ledger(state,actor,cmd,now,'Journal',clawback,':clawback:' + index);
    }
    row.status = 'Cancelled';
    row.eligible = false;
  }
  const before = {...booking};
  booking.cancelledAt = now;
  booking.refund = refund;
  booking.deduction = deduction;
  const item = active(state.collections.inventory,booking.item);
  if (item) setItemStatus(state,item,'Available',cmd,now);
  log(state,actor,now,'cancel','booking',before,booking);
}

const plans = {
  Trial:{records:150,users:1,bytes:2000000},
  Basic:{records:5000,users:3,bytes:12000000},
  Pro:{records:100000,users:10,bytes:40000000},
  Enterprise:{records:100000,users:50,bytes:40000000}
};
export {plans};

export function applyCommand(previous,actor,cmd,now,track = true) {
  if (!actor || actor.disabled || actor.companyId !== previous.companyId ||
      cmd.companyId !== previous.companyId) throw new Error('Company access denied');
  if (!/^[a-zA-Z0-9-]{8,100}$/.test(cmd.id) || !/^[a-zA-Z0-9-]{8,100}$/.test(cmd.deviceId)) throw new Error('Invalid command');
  if (cmd.recordId && !/^[a-zA-Z0-9-]{8,100}$/.test(cmd.recordId)) throw new Error('Invalid record');
  const known = Object.hasOwn(previous.operations,cmd.id) ? previous.operations[cmd.id] : null;
  if (known) {
    if (known !== actor.id) throw new Error('Command ID already used');
    return previous;
  }
  if (previous.subscription.expires && now > previous.subscription.expires &&
      !['theme','billingRequest'].includes(cmd.type)) throw new Error('Subscription expired. Workspace is read-only.');
  const commandModules={book:'booking',receipt:'payments',cancel:'booking',transfer:'booking',lateFee:'booking',
    decide:'approvals',approveCommission:'commissions',payout:'commissions',voucher:'vouchers',
    close:'vouchers',account:'accounts',expense:'expenses',purchase:'purchases',receivePurchase:'purchases',
    payPurchase:'purchases',payroll:'payroll',saveReport:'reportViews',stock:'stock'};
  const section = ['upsert','delete','restore'].includes(cmd.type) ? cmd.section : commandModules[cmd.type];
  if (!planAllows(previous.subscription.plan,section)) {
    throw new Error('Module is unavailable on this plan');
  }
  if (!privileged(actor) && ['book','receipt','expense','voucher'].includes(cmd.type)) {
    const day = 86400000;
    const today = Math.floor((now + 5*3600000)/day);
    const posting = Date.parse(cmd.date + 'T00:00:00Z')/day;
    if (!Number.isFinite(posting) || posting < today-7 || posting > today) {
      throw new Error('Posting date must be within the last seven days');
    }
  }
  const state = JSON.parse(JSON.stringify(previous));
  if (['upsert','delete','restore'].includes(cmd.type)) recordCommand(state,actor,cmd,now);
  else if (cmd.type === 'book') book(state,actor,cmd,now);
  else if (cmd.type === 'receipt') receipt(state,actor,cmd,now);
  else if (cmd.type === 'lateFee') lateFeeAction(state,actor,cmd,now);
  else if (cmd.type === 'transfer') transfer(state,actor,cmd,now);
  else if (cmd.type === 'decide') {
    if (!privileged(actor)) throw new Error('Approval permission denied');
    const row=state.approvals?.find(item=>item.id===cmd.approval&&item.status==='Pending');
    if (!row) throw new Error('Approval unavailable');
    const before={...row};
    if (cmd.approve === true) {
      book(state,actor,row.request,now,true);
      state.bookings.at(-1).createdBy=row.requestedBy;
    }
    row.status=cmd.approve===true?'Approved':'Rejected';
    row.decidedAt=now;
    log(state,actor,now,'decide','approvals',before,row);
  }
  else if (cmd.type === 'expense') expenseAction(state,actor,cmd,now);
  else if (cmd.type === 'stock') stockAction(state,actor,cmd,now);
  else if (['purchase','receivePurchase','payPurchase'].includes(cmd.type)) purchaseAction(state,actor,cmd,now);
  else if (cmd.type === 'payroll') payrollAction(state,actor,cmd,now);
  else if (cmd.type === 'saveReport') {
    if (!permitted(actor,'vouchers','view')) throw new Error('Reports permission denied');
    state.reportViews ??= {};
    const mine=state.reportViews[actor.id] ?? (state.reportViews[actor.id]=[]);
    const name=textField(cmd.name,'name');
    if(!name.trim()||mine.length>=40) throw new Error('Enter a name or remove unused reports');
    mine.push({id:cmd.id,name,from:cmd.from??'',to:cmd.to??''});
  }
  else if (cmd.type === 'cancel') cancel(state,actor,cmd,now);
  else if (['approveCommission','payout'].includes(cmd.type)) commissionAction(state,actor,cmd,now);
  else if (cmd.type === 'voucher') {
    if (!permitted(actor,'vouchers','add')) throw new Error('Voucher permission denied');
    state.manualVoucherIds ??= [];
    if (cmd.reversalOf && !privileged(actor)) throw new Error('Reversal permission denied');
    if (cmd.reversalOf && !state.manualVoucherIds.includes(cmd.reversalOf)) throw new Error('Use the original workflow to correct a linked posting');
    ledger(state,actor,cmd,now,cmd.kind,cmd.lines,'',cmd.reversalOf ?? null);
    state.manualVoucherIds.push(cmd.id);
  } else if (cmd.type === 'close') {
    if (!privileged(actor) || !/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(cmd.period)) throw new Error('Invalid period or permission');
    const collection = cmd.period.length === 4 ? state.closedYears : state.closedMonths;
    if (!collection.includes(cmd.period)) collection.push(cmd.period);
    log(state,actor,now,'close','vouchers',null,cmd.period);
  } else if (cmd.type === 'account') {
    if (!privileged(actor) || !['Asset','Liability','Equity','Income','Expense'].includes(cmd.kind) ||
        typeof cmd.name !== 'string' || !cmd.name.trim() || cmd.name.length > 100) throw new Error('Invalid account or permission');
    const account = {id:cmd.id,name:cmd.name,type:cmd.kind};
    state.accounts.push(account);
    log(state,actor,now,'add','accounts',null,account);
  } else if (cmd.type === 'theme') {
    const theme = cmd.theme;
    if (!theme || typeof theme !== 'object' || JSON.stringify(theme).length > 2000) throw new Error('Invalid theme');
    state.themes[actor.id] = theme;
  } else if (cmd.type === 'settings') {
    if (!privileged(actor)) throw new Error('Settings permission denied');
    if (typeof cmd.name !== 'string' || !cmd.name.trim() || cmd.name.length > 100 ||
      !/^[A-Z]{3}$/.test(cmd.currency) || !Number.isInteger(cmd.discountThreshold) ||
      cmd.discountThreshold < 0 || cmd.discountThreshold > 100) throw new Error('Invalid company settings');
    if (cmd.currency !== state.currency && state.vouchers.length) {
      throw new Error('Currency cannot change once finance entries have been posted');
    }
    state.name = cmd.name;
    state.currency = cmd.currency;
    state.settings.discountThreshold = cmd.discountThreshold;
    if (cmd.commissionRule) {
      evaluateCommissions({net:1000000,paid:0,rule:{trigger:cmd.commissionRule.trigger,
        levels:[{...cmd.commissionRule.dealer,payeeId:'test'},...(cmd.commissionRule.levels ?? [])]}});
      state.settings.commissionRule = cmd.commissionRule;
    }
    if(cmd.lateFee!==undefined) {
      if (!Number.isInteger(cmd.lateFee.days)||cmd.lateFee.days<1||cmd.lateFee.days>365) throw new Error('Invalid late-fee timing');
      state.settings.lateFee={days:cmd.lateFee.days,amount:numeric(cmd.lateFee.amount,'Late fee')};
    }
    if (typeof cmd.logoVisible==='boolean') state.settings.logoVisible=cmd.logoVisible;
    if (cmd.logo !== undefined) {
      if (cmd.logo && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(cmd.logo)) throw new Error('Invalid logo');
      state.settings.logo = textField(cmd.logo,'cover');
    }
    if (cmd.alerts && typeof cmd.alerts.enabled === 'boolean' && typeof cmd.alerts.body === 'string' &&
        cmd.alerts.body.length <= 4000) state.settings.alerts = cmd.alerts;
    log(state,actor,now,'edit','settings',previous.settings,state.settings);
  } else if (cmd.type === 'billingRequest') {
    if (actor.role !== 'Owner' || !Object.hasOwn(plans,cmd.plan)) throw new Error('Billing permission denied');
    state.subscription = {...state.subscription,request:{plan:cmd.plan,at:now,
      method:textField(cmd.method,'method'),reference:textField(cmd.reference,'reference'),
      proof:textField(cmd.proof ?? '','attachment')}};
  } else throw new Error('Unknown command');

  const limit = plans[state.subscription.plan] ?? plans.Pro;
  const count = Object.values(state.collections).reduce((sum, rows) => sum + rows.length, 0) + state.bookings.length;
  if (count > limit.records) throw new Error('Plan record limit reached');
  if (track) state.operations[cmd.id] = actor.id;
  state.revision++;
  state.changedAt = now;
  return state;
}

export function bookingGross(booking) {
  return booking.schedule.reduce((sum,row)=>addMinorUnits(sum,row.fee??0),booking.net);
}

export function bookingBalance(booking) {
  return booking.cancelledAt?0:bookingGross(booking)-booking.paid;
}

export function scheduleBalances(booking) {
  const scheduled = booking.schedule.reduce((sum,row) => sum + row.amount, 0);
  let remaining = Math.max(0,booking.paid - (booking.token ?? booking.net - scheduled));
  return booking.schedule.map(row => {
    const fee=row.fee??0;
    const paid = Math.min(remaining,row.amount+fee);
    remaining -= paid;
    return {...row,fee,paid,balance:row.amount+fee-paid};
  });
}
