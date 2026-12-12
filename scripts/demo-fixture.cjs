'use strict';
// Fictional ledger. Never reads Sheets, credentials, or user exports.
function syntheticContext(Utilities) {
  const today=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM-dd');
  const [year,month,day]=today.split('-').map(Number);
  const categories=['Salary','Housing & utilities','Food & Dining','Groceries','Transport','Health','Investment & Savings','Credit Card Payments'];
  const categoryMap=Object.fromEntries(categories.map(name=>[name.toLowerCase(),{name,superCategory:name==='Salary'?'Income':name==='Investment & Savings'?'Growth':'Living',expenseNature:'Variable',essentiality:'Essential'}]));
  const transactions=[];
  const accounts=[{account:'DEMO_SAVINGS',accountAlias:'Example Savings',bank:'Example Bank',accountType:'Savings',instrument:'UPI'},{account:'DEMO_CC',cardName:'Example Credit Card',bank:'Example Bank',accountType:'Credit Card',instrument:'Credit Card',creditLimit:100000}];
  const add=(period,d,amount,txnType,category,merchant,acc=0,extra={})=>{
    const date=period+'-'+String(d).padStart(2,'0'), a=accounts[acc];
    transactions.push(Object.assign({transactionId:'DEMO-'+String(transactions.length+1).padStart(4,'0'),dateStr:date,timeStr:'12:00:00',datePrecision:'DATETIME',sortTs:Date.parse(date+'T12:00:00+05:30'),period,budgetMonth:period,incomeMonth:period,signedAmount:amount,currency:'INR',txnType,category,categoryKey:category.toLowerCase(),merchantDisplay:merchant,merchantRaw:merchant,merchantCleaned:merchant,bank:a.bank,accountType:a.accountType,accountCode:a.account,accountLabel:a.accountAlias||a.cardName,instrument:a.instrument,availableBalanceAfter:null,purpose:'',referenceNo:'',validationFlag:'VALID',reviewStatus:'Approved',isExcluded:false,isInvestment:txnType==='investment',isCardPayment:txnType==='card_payment',isInternalTransfer:false,isRecurring:false,needsReview:false},extra));
  };
  for(let i=5;i>=0;i--){
    const p=new Date(Date.UTC(year,month-1-i,1)).toISOString().slice(0,7), max=i===0?day:28;
    add(p,1,85000,'income','Salary','Example Employer');
    if(max>=2)add(p,2,-18000,'expense','Housing & utilities','Rent',0,{isRecurring:true});
    if(max>=3)add(p,3,-12000,'investment','Investment & Savings','Index Fund SIP',0,{isRecurring:true});
    if(max>=5)add(p,5,-4500,'expense','Groceries','Neighbourhood Market',1);
    if(max>=7)add(p,7,-900,'expense','Food & Dining','Cafe Juniper',1);
    if(max>=9)add(p,9,-750,'expense','Transport','Metro Travel');
    if(max>=10)add(p,10,-1800,'expense','Health','Example Pharmacy',0,i===0?{needsReview:true,reviewStatus:'Pending',reviewReason:'Demo review example'}:{});
    if(max>=12)add(p,12,-650,'expense','Food & Dining','Cafe Juniper',1);
    if(max>=16)add(p,16,-6000,'card_payment','Credit Card Payments','Example Credit Card');
    if(max>=20)add(p,20,-2200,'expense','Housing & utilities','Electricity',0,{isRecurring:true});
    if(max>=23)add(p,23,-2500,'expense','Groceries','Neighbourhood Market',1);
    if(max>=26)add(p,26,-1000,'expense','Transport','Metro Travel');
  }
  return {transactions,categoryMap,configAccounts:accounts,configBaselines:[{accountCode:'DEMO_SAVINGS',accountName:'Example Savings',baselineBalance:55000},{accountCode:'DEMO_CC',accountName:'Example Credit Card',baselineBalance:0,creditLimit:100000}],recurringObligations:[{name:'Rent',typicalAmount:18000,nextPaymentDate:today.slice(0,7)+'-02',cadence:'Monthly',verificationStatus:'CONFIRMED',category:'Housing & utilities'},{name:'Electricity',typicalAmount:2200,nextPaymentDate:today.slice(0,7)+'-20',cadence:'Monthly',verificationStatus:'CONFIRMED',category:'Housing & utilities'}],sources:[],rules:[],monthlySummary:[],dashboardCalc:[],holidayCalendar:[]};
}
function demoUtilities(){
  return {formatDate(date,zone,pattern){
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
    return pattern.replace(/yyyy|MM|dd|HH|mm|ss|XXX|'T'/g,k=>({yyyy:parts.year,MM:parts.month,dd:parts.day,HH:parts.hour,mm:parts.minute,ss:parts.second,XXX:'+05:30',"'T'":'T'})[k]);
  },getUuid:()=> '00000000-0000-4000-8000-000000000000'};
}
function makeSnapshot(source){
  const Utilities=demoUtilities();
  const PropertiesService={getScriptProperties:()=>({getProperty:()=>null})};
  const ctx=syntheticContext(Utilities);
  const period=Utilities.formatDate(new Date(),'Asia/Kolkata','yyyy-MM');
  const run=new Function('Utilities','PropertiesService','ctx','period',source+'\nloadWorkbookContext_=()=>ctx;\nreturn buildBootstrapPayload_({getSheetByName:()=>null,getUrl:()=>""},{}, "budget_month",{hideIncome:false,maskDefault:false,aiEnabled:false},period,period,[],{fastOverviewOnly:false});');
  return run(Utilities,PropertiesService,ctx,period);
}
module.exports={makeSnapshot,syntheticContext,demoUtilities};
