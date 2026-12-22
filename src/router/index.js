import { createRouter, createWebHistory } from "vue-router";
import OverviewView from "../views/OverviewView.vue";
import InvoicesView from "../views/InvoicesView.vue";
import TransactionsView from "../views/TransactionsView.vue";
import LedgerAccountsView from "../views/LedgerAccountsView.vue";
import BankView from "../views/BankView.vue";
import ExternalsView from "../views/ExternalsView.vue";
import CompanyDetailsView from "../views/CompanyDetailsView.vue";
import PlaceholderView from "../views/PlaceholderView.vue";
import ProductsView from "../views/ProductsView.vue";
import ReportsView from "../views/ReportsView.vue";

const routes = [
  { path: "/", redirect: "/overzicht" },
  {
    path: "/overzicht",
    name: "overview",
    component: OverviewView,
    meta: { label: "Overzicht" },
  },
  {
    path: "/facturen",
    name: "invoices",
    component: InvoicesView,
    meta: { label: "Facturen" },
  },
  {
    path: "/producten-diensten",
    name: "products",
    component: ProductsView,
    meta: { label: "Producten & diensten" },
  },
  {
    path: "/bank",
    name: "bank",
    component: BankView,
    meta: { label: "Bank" },
  },
  {
    path: "/transacties",
    name: "transactions",
    component: TransactionsView,
    meta: { label: "Transacties" },
  },
  {
    path: "/grootboekrekeningen",
    name: "grootboekrekeningen",
    component: LedgerAccountsView,
    meta: { label: "Grootboekrekeningen" },
  },
  {
    path: "/klanten",
    name: "externals",
    component: ExternalsView,
    meta: { label: "Externen" },
  },
  {
    path: "/rapportages",
    name: "reports",
    component: ReportsView,
    meta: { label: "Rapportages" },
  },
  {
    path: "/instellingen",
    name: "settings",
    component: CompanyDetailsView,
    meta: { label: "Instellingen" },
  },
  {
    path: "/hulp-support",
    name: "support",
    component: PlaceholderView,
    meta: { label: "Hulp & support" },
  },
  { path: "/:pathMatch(.*)*", redirect: "/overzicht" },
];

export default createRouter({
  history: createWebHistory(),
  routes,
});
