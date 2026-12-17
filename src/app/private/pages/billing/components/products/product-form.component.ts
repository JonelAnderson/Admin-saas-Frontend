import { Component, Input, OnInit, signal } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { NgSelectModule } from '@ng-select/ng-select';
import { SharedModule } from '@shared/shared.module';
import { AlertModalService } from '@shared/service/alert-modal.service';
import { PRODUCT_API_MODE_OPTIONS, PRODUCT_ICON_OPTIONS, ProductApiMode, ProductRequest, ProductResponse, serverMessages } from '../../models/billing.models';
import { ProductService } from '../../services/billing.services';

/**
 * Crear o editar un producto (productId = null crea). Las banderas dicen qué lleva un plan del producto: con planes creados no se
 * pueden cambiar (el servidor lo rechaza), por eso aquí se bloquean y se avisa.
 */
@Component({
  selector: 'app-product-form',
  imports: [SharedModule, NgSelectModule],
  templateUrl: './product-form.component.html'
})
export class ProductFormComponent implements OnInit {
  @Input() productId: number | null = null;

  readonly apiModes = PRODUCT_API_MODE_OPTIONS;
  readonly icons = PRODUCT_ICON_OPTIONS;
  readonly saving = signal(false);
  /** Planes del producto que se edita: con ellos las reglas quedan fijas. */
  readonly planCount = signal(0);
  form: FormGroup;
  submitted = false;

  constructor(private fb: FormBuilder, private products: ProductService, private alerts: AlertModalService, public activeModal: NgbActiveModal) {
    this.form = this.fb.group({
      code: ['', [Validators.required, Validators.maxLength(32), Validators.pattern(/^[A-Za-z0-9-]+$/)]],
      name: ['', [Validators.required, Validators.maxLength(100)]],
      description: ['', Validators.maxLength(500)],
      icon: ['icon-box'],
      sortOrder: [0, [Validators.required, Validators.min(0)]],
      hasCoreLimits: [true],
      companiesLabel: ['Empresas', Validators.maxLength(40)],
      usersLabel: ['Usuarios', Validators.maxLength(40)],
      branchesLabel: ['Sucursales', Validators.maxLength(40)],
      allowsAi: [false],
      apiMode: [ProductApiMode.None],
      managesInstances: [false]
    });
  }

  get locked(): boolean {
    return this.planCount() > 0;
  }

  get hasCore(): boolean {
    return !!this.form.value.hasCoreLimits;
  }

  ngOnInit(): void {
    if (this.productId) {
      this.products.byId(this.productId).subscribe((resp) => {
        if (resp.succeeded) {
          const p = resp.data as ProductResponse;
          this.planCount.set(p.planCount);
          this.form.patchValue(p);
          if (p.planCount > 0) {
            ['hasCoreLimits', 'allowsAi', 'apiMode', 'managesInstances'].forEach((name) => this.form.get(name)!.disable());
          }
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
    const body: ProductRequest = {
      ...v,
      code: (v.code ?? '').trim().toLowerCase(),
      icon: v.icon || 'icon-box',
      // Si no lleva límites base, sus nombres no se usan.
      companiesLabel: v.hasCoreLimits ? v.companiesLabel : null,
      usersLabel: v.hasCoreLimits ? v.usersLabel : null,
      branchesLabel: v.hasCoreLimits ? v.branchesLabel : null
    };
    this.saving.set(true);
    const call = this.productId ? this.products.update({ ...body, id: this.productId }) : this.products.create(body);
    call.subscribe({
      next: async (resp) => {
        this.saving.set(false);
        if (resp.succeeded) {
          this.activeModal.close(true);
          await this.alerts.showNotification('Listo', serverMessages(resp, 'Producto guardado.'), 'success');
        } else {
          await this.alerts.showNotification('Atención', serverMessages(resp, 'No se pudo guardar el producto.'), 'warning');
        }
      },
      error: async (err) => {
        this.saving.set(false);
        await this.alerts.showNotification('Error', serverMessages(err?.error, 'No se pudo guardar el producto.'), 'danger');
      }
    });
  }
}
