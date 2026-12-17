import { Component, Input, OnInit, computed, signal } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { NgSelectModule } from '@ng-select/ng-select';
import { SharedModule } from '@shared/shared.module';
import { AlertModalService } from '@shared/service/alert-modal.service';
import { coreLimitLabels, CURRENCY_OPTIONS, PlanRequest, ProductApiMode, ProductResponse, serverMessages } from '../../models/billing.models';
import { PlanService, ProductService } from '../../services/billing.services';

/** Crear o editar un plan (planId = null crea). Los límites que no aplican al producto se envían vacíos. */
@Component({
  selector: 'app-plan-form',
  imports: [SharedModule, NgSelectModule],
  templateUrl: './plan-form.component.html'
})
export class PlanFormComponent implements OnInit {
  @Input() planId: number | null = null;

  /** Productos activos para elegir; al editar se agrega el del plan aunque esté inactivo. */
  private readonly currentProductId = signal<number | null>(null);
  readonly products = computed<ProductResponse[]>(() => {
    const current = this.currentProductId();
    return this.productService.catalog().filter((p) => p.isActive || p.id === current);
  });
  readonly currencies = CURRENCY_OPTIONS;
  readonly apiPlans = [
    { value: 'free', label: 'free' },
    { value: 'pro', label: 'pro' },
    { value: 'business', label: 'business' }
  ];
  readonly saving = signal(false);
  form: FormGroup;
  submitted = false;

  constructor(private fb: FormBuilder, private plans: PlanService, private productService: ProductService, private alerts: AlertModalService, public activeModal: NgbActiveModal) {
    // Tope razonable: un RUC pegado por error (20552103816) ya no pasa el formulario ni llega al servidor como entero fuera de rango.
    const limit = [null as number | null, [Validators.min(1), Validators.max(1000000)]];
    this.form = this.fb.group({
      productId: [null as number | null, Validators.required],
      code: ['', [Validators.required, Validators.maxLength(32), Validators.pattern(/^[A-Za-z0-9_-]+$/)]],
      name: ['', [Validators.required, Validators.maxLength(100)]],
      description: ['', Validators.maxLength(500)],
      monthlyPrice: [0, [Validators.required, Validators.min(0)]],
      yearlyPrice: [null, Validators.min(0)],
      currency: ['PEN', Validators.required],
      trialDays: [0, [Validators.required, Validators.min(0), Validators.max(90)]],
      sortOrder: [0, [Validators.required, Validators.min(0)]],
      maxCompanies: limit,
      maxUsers: limit,
      maxBranches: limit,
      includesAi: [false],
      apiPlanSlug: [null as string | null],
      maxIssuers: limit,
      maxDocumentsPerMonth: limit
    });
  }

  /** Producto elegido: sus banderas dicen qué lleva el plan (límites base, IA, API SUNAT). */
  get product(): ProductResponse | undefined {
    return this.productService.find(this.form.value.productId);
  }

  /** Solo los productos que lo permiten incluyen IA. */
  get allowsAi(): boolean {
    return !!this.product?.allowsAi;
  }

  /** Los productos con límites base piden empresas, usuarios y sucursales (con el nombre que el producto les da). */
  get hasCore(): boolean {
    return !!this.product?.hasCoreLimits;
  }

  get labels(): { companies: string; users: string; branches: string } {
    return coreLimitLabels(this.product);
  }

  /** El producto de la propia API exige plan de la API; los demás lo ofrecen opcional; algunos no la admiten. */
  get apiMode(): ProductApiMode {
    return this.product?.apiMode ?? ProductApiMode.None;
  }

  get isApiProduct(): boolean {
    return this.apiMode === ProductApiMode.Own;
  }

  get hasApiSection(): boolean {
    return this.apiMode !== ProductApiMode.None;
  }

  /** Un plan de la API siempre lleva límites de la API; los demás solo si la incluyen. */
  get hasApi(): boolean {
    return this.isApiProduct || (this.hasApiSection && !!this.form.value.apiPlanSlug);
  }

  ngOnInit(): void {
    this.productService.ensureLoaded();
    if (this.planId) {
      this.plans.byId(this.planId).subscribe((resp) => {
        if (resp.succeeded) {
          this.currentProductId.set(resp.data.productId);
          this.form.patchValue(resp.data);
        }
      });
    }
  }

  invalid(name: string): boolean {
    const c = this.form.get(name);
    return !!c && c.invalid && (c.touched || this.submitted);
  }

  save(): void {
    this.submitted = true;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const core = this.hasCore;
    if (this.isApiProduct && !v.apiPlanSlug) {
      this.form.get('apiPlanSlug')?.setErrors({ required: true });
      this.form.markAllAsTouched();
      return;
    }
    const apiSlug = this.hasApiSection ? v.apiPlanSlug || null : null;
    const hasApi = this.isApiProduct || !!apiSlug;
    const body: PlanRequest = {
      ...v,
      code: (v.code ?? '').trim().toUpperCase(),
      maxCompanies: core ? v.maxCompanies : null,
      maxUsers: core ? v.maxUsers : null,
      maxBranches: core ? v.maxBranches : null,
      includesAi: this.allowsAi && v.includesAi,
      apiPlanSlug: apiSlug,
      maxIssuers: hasApi ? v.maxIssuers : null,
      maxDocumentsPerMonth: hasApi ? v.maxDocumentsPerMonth : null
    };
    this.saving.set(true);
    const call = this.planId ? this.plans.update({ ...body, id: this.planId }) : this.plans.create(body);
    call.subscribe({
      next: async (resp) => {
        this.saving.set(false);
        if (resp.succeeded) {
          this.activeModal.close(true);
          await this.alerts.showNotification('Listo', serverMessages(resp, 'Plan guardado.'), 'success');
        } else {
          await this.alerts.showNotification('Atención', serverMessages(resp, 'No se pudo guardar el plan.'), 'warning');
        }
      },
      error: async (err) => {
        this.saving.set(false);
        await this.alerts.showNotification('Error', serverMessages(err?.error, 'No se pudo guardar el plan.'), 'danger');
      }
    });
  }
}
