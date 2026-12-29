// Create a listing (/owner/listings/new) or edit one (/owner/listings/:id/edit).
// New listings are saved as drafts; the owner publishes once at least one photo exists.
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { createEquipment, getEquipment, listCategories, updateEquipment, uploadEquipmentPhotos } from '../../api/equipment.js';
import FormMessage from '../../components/FormMessage.jsx';
import SelectField from '../../components/form/SelectField.jsx';
import TextField from '../../components/form/TextField.jsx';
import ListingStatusControl from '../../components/owner/ListingStatusControl.jsx';
import PhotoManager from '../../components/owner/PhotoManager.jsx';
import PhotoPicker from '../../components/owner/PhotoPicker.jsx';
import PickupPointPicker from '../../components/map/PickupPointPicker.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { formatNPR } from '../../utils/format.js';
import { insideServiceArea } from '../../utils/geo.js';
import { CONDITION_HINTS, CONDITION_LABELS, STATUS_DESCRIPTIONS, STATUS_LABELS, formatRate } from '../../utils/listing.js';
import { fieldErrorsFromApi, focusFirstInvalid, hasErrors, validateMaxLength } from '../../utils/validation.js';

const MAX_SPECS = 15;
const MONEY = /^\d{1,8}(\.\d{1,2})?$/;

function toForm(listing) {
  if (!listing) {
    return {
      title: '', categoryId: '', condition: '', brand: '', model: '', description: '',
      rentalRate: '', depositAmount: '', minRentalDays: '1', maxRentalDays: '30',
      locationCity: '', locationArea: '', pickupInstructions: '', specifications: [],
      pickupLatitude: '', pickupLongitude: '', pickupAddress: '',
    };
  }
  return {
    title: listing.title,
    categoryId: String(listing.category.id),
    condition: listing.condition,
    brand: listing.brand ?? '',
    model: listing.model ?? '',
    description: listing.description,
    rentalRate: String(Number(listing.rentalRate)),
    depositAmount: String(Number(listing.depositAmount)),
    minRentalDays: String(listing.minRentalDays),
    maxRentalDays: String(listing.maxRentalDays),
    locationCity: listing.location.city,
    locationArea: listing.location.area ?? '',
    pickupInstructions: listing.pickupInstructions ?? '',
    pickupLatitude: listing.pickup?.point ? String(listing.pickup.point.latitude) : '',
    pickupLongitude: listing.pickup?.point ? String(listing.pickup.point.longitude) : '',
    pickupAddress: listing.pickup?.address ?? '',
    specifications: listing.specifications.map((spec) => ({ ...spec })),
  };
}

// Both coordinates or neither, as numbers, inside Nepal (the server checks the same).
const COORDINATE = /^-?\d{1,3}(\.\d+)?$/;
function validatePickupPoint(values) {
  const latitude = values.pickupLatitude.trim();
  const longitude = values.pickupLongitude.trim();
  if (!latitude && !longitude) return {};
  if (!latitude) return { pickupLatitude: 'Enter the latitude too, or remove the point.' };
  if (!longitude) return { pickupLongitude: 'Enter the longitude too, or remove the point.' };
  if (!COORDINATE.test(latitude)) return { pickupLatitude: 'Enter the latitude as a number, e.g. 27.6727.' };
  if (!COORDINATE.test(longitude)) return { pickupLongitude: 'Enter the longitude as a number, e.g. 85.3136.' };
  if (!insideServiceArea(Number(latitude), Number(longitude))) {
    return { pickupLatitude: 'This point is outside Nepal. Check the latitude and longitude (they may be swapped).' };
  }
  return {};
}

function validate(values) {
  const errors = {};
  const title = values.title.trim();
  if (title.length < 5) errors.title = 'Use at least 5 characters, e.g. "Bosch impact drill".';
  else errors.title = validateMaxLength(title, 150);
  if (!values.categoryId) errors.categoryId = 'Choose a category.';
  if (!values.condition) errors.condition = 'Choose the condition of the equipment.';
  const description = values.description.trim();
  if (description.length < 20) errors.description = 'Use at least 20 characters so renters know what is included.';
  else errors.description = validateMaxLength(description, 5000);

  const rate = values.rentalRate.trim();
  if (!MONEY.test(rate)) errors.rentalRate = 'Enter the price in rupees with at most 2 decimal places, e.g. 1500.';
  else if (Number(rate) <= 0) errors.rentalRate = 'The rental price must be more than Rs. 0.';
  else if (Number(rate) > 1_000_000) errors.rentalRate = 'The rental price can be at most Rs. 10,00,000 per day.';

  const deposit = values.depositAmount.trim();
  if (!MONEY.test(deposit)) errors.depositAmount = 'Enter the deposit in rupees, e.g. 3000. Enter 0 for no deposit.';
  else if (Number(deposit) > 10_000_000) errors.depositAmount = 'The deposit can be at most Rs. 1,00,00,000.';

  const min = Number(values.minRentalDays);
  const max = Number(values.maxRentalDays);
  if (!Number.isInteger(min) || min < 1 || min > 365) errors.minRentalDays = 'Enter a whole number of days from 1 to 365.';
  if (!Number.isInteger(max) || max < 1 || max > 365) errors.maxRentalDays = 'Enter a whole number of days from 1 to 365.';
  else if (!errors.minRentalDays && max < min) errors.maxRentalDays = 'The maximum rental must be at least the minimum rental.';

  if (values.locationCity.trim().length < 2) errors.locationCity = 'Enter the city where the equipment is picked up.';
  errors.locationArea = validateMaxLength(values.locationArea, 120);
  errors.brand = validateMaxLength(values.brand, 80);
  errors.model = validateMaxLength(values.model, 80);
  errors.pickupInstructions = validateMaxLength(values.pickupInstructions, 1000);
  errors.pickupAddress = validateMaxLength(values.pickupAddress, 255);
  Object.assign(errors, validatePickupPoint(values));

  const specs = values.specifications.filter((spec) => spec.name.trim() || spec.value.trim());
  const names = specs.map((spec) => spec.name.trim().toLowerCase());
  if (specs.some((spec) => !spec.name.trim() || !spec.value.trim())) errors.specifications = 'Each specification needs both a name and a value.';
  else if (new Set(names).size !== names.length) errors.specifications = 'Each specification name can only be used once.';
  return errors;
}

function toPayload(values) {
  return {
    title: values.title.trim(),
    categoryId: Number(values.categoryId),
    condition: values.condition,
    brand: values.brand.trim(),
    model: values.model.trim(),
    description: values.description.trim(),
    rentalRate: values.rentalRate.trim(),
    pricingUnit: 'day',
    depositAmount: values.depositAmount.trim(),
    minRentalDays: Number(values.minRentalDays),
    maxRentalDays: Number(values.maxRentalDays),
    locationCity: values.locationCity.trim(),
    locationArea: values.locationArea.trim(),
    pickupInstructions: values.pickupInstructions.trim(),
    pickupAddress: values.pickupAddress.trim(),
    pickupLocation: values.pickupLatitude.trim() && values.pickupLongitude.trim()
      ? { latitude: Number(values.pickupLatitude), longitude: Number(values.pickupLongitude) }
      : null,
    specifications: values.specifications
      .filter((spec) => spec.name.trim() || spec.value.trim())
      .map((spec) => ({ name: spec.name.trim(), value: spec.value.trim() })),
  };
}

function apiErrorsToFields(error) {
  const fields = fieldErrorsFromApi(error);
  const specKey = Object.keys(fields).find((key) => key.startsWith('specifications'));
  if (specKey && !fields.specifications) fields.specifications = fields[specKey];
  // pickupLocation.latitude / .longitude (or the whole object) -> the two coordinate fields.
  if (fields['pickupLocation.longitude']) fields.pickupLongitude = fields['pickupLocation.longitude'];
  const pointError = fields['pickupLocation.latitude'] ?? fields.pickupLocation;
  if (pointError) fields.pickupLatitude = pointError;
  return fields;
}

function FormSection({ title, description, children }) {
  return (
    <section className="grid gap-4 border-t border-line pt-6 md:grid-cols-[14rem_1fr] md:gap-8">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-sage">{description}</p>}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function ListingForm({ categories, listing, onSaved }) {
  const navigate = useNavigate();
  const formRef = useRef(null);
  const isEdit = Boolean(listing);
  const [values, setValues] = useState(() => toForm(listing));
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [photoProblems, setPhotoProblems] = useState([]);

  function setField(name, value) {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  }
  const handleChange = (event) => setField(event.target.name, event.target.value);

  function updateSpec(index, key, value) {
    setField('specifications', values.specifications.map((spec, i) => (i === index ? { ...spec, [key]: value } : spec)));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    if (hasErrors(found)) {
      setMessage({ tone: 'error', text: 'Some fields need attention.' });
      focusFirstInvalid(formRef.current);
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      if (isEdit) {
        const updated = await updateEquipment(listing.id, toPayload(values));
        onSaved(updated);
        setValues(toForm(updated));
        setMessage({ tone: 'success', text: 'Changes saved.' });
        setSaving(false);
        return;
      }

      const created = await createEquipment(toPayload(values));
      let flash = { tone: 'success', text: 'Listing saved as a draft. Publish it when you are ready.' };
      if (photos.length > 0) {
        try {
          await uploadEquipmentPhotos(created.id, photos);
        } catch (uploadError) {
          flash = { tone: 'error', text: `The listing was saved as a draft, but the photos were not uploaded: ${uploadError.message} Add them below.` };
        }
      }
      navigate(`/owner/listings/${created.id}/edit`, { replace: true, state: { flash } });
    } catch (error) {
      // The form keeps every value so the owner only fixes what was rejected.
      setErrors(apiErrorsToFields(error));
      setMessage({ tone: 'error', text: error.code === 'VALIDATION_ERROR' ? 'Some fields need attention.' : error.message });
      setSaving(false);
      focusFirstInvalid(formRef.current);
    }
  }

  const categoryOptions = categories.map((category) => ({ value: String(category.id), label: category.name }));
  const conditionOptions = Object.entries(CONDITION_LABELS).map(([value, label]) => ({ value, label }));
  const pricePreview = MONEY.test(values.rentalRate.trim()) && Number(values.rentalRate) > 0
    ? `${formatRate(values.rentalRate)}${MONEY.test(values.depositAmount.trim()) && Number(values.depositAmount) > 0 ? ` plus a refundable deposit of ${formatNPR(values.depositAmount)}` : ', no deposit'}`
    : null;

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-6">
      <FormMessage tone={message?.tone}>{message?.text}</FormMessage>

      <FormSection title="The equipment" description="Name it the way renters would search for it.">
        <TextField id="title" name="title" label="Title" placeholder="e.g. Bosch GSB 13 RE impact drill"
          value={values.title} onChange={handleChange} error={errors.title} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField id="categoryId" name="categoryId" label="Category" placeholder="Choose a category"
            options={categoryOptions} value={values.categoryId} onChange={handleChange} error={errors.categoryId} />
          <SelectField id="condition" name="condition" label="Condition" placeholder="Choose condition"
            options={conditionOptions} value={values.condition} onChange={handleChange} error={errors.condition}
            hint={values.condition ? CONDITION_HINTS[values.condition] : undefined} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="brand" name="brand" label="Brand (optional)" value={values.brand} onChange={handleChange} error={errors.brand} />
          <TextField id="model" name="model" label="Model (optional)" value={values.model} onChange={handleChange} error={errors.model} />
        </div>
        <TextField id="description" name="description" label="Description" multiline rows={5}
          hint="What is included, what it is suited for, and anything renters should know."
          value={values.description} onChange={handleChange} error={errors.description} />
      </FormSection>

      <FormSection title="Price and rental length" description="Renters see the full price and deposit before they request a booking.">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="rentalRate" name="rentalRate" label="Rental price (Rs. per day)" inputMode="decimal" placeholder="e.g. 450"
            value={values.rentalRate} onChange={handleChange} error={errors.rentalRate} />
          <TextField id="depositAmount" name="depositAmount" label="Security deposit (Rs.)" inputMode="decimal" placeholder="e.g. 3000, or 0"
            hint="Refundable. Enter 0 if you don't take a deposit."
            value={values.depositAmount} onChange={handleChange} error={errors.depositAmount} />
          <TextField id="minRentalDays" name="minRentalDays" label="Minimum rental (days)" type="number" min="1" max="365"
            value={values.minRentalDays} onChange={handleChange} error={errors.minRentalDays} />
          <TextField id="maxRentalDays" name="maxRentalDays" label="Maximum rental (days)" type="number" min="1" max="365"
            value={values.maxRentalDays} onChange={handleChange} error={errors.maxRentalDays} />
        </div>
        {pricePreview && <p className="text-sm text-sage">Renters will see: <span className="text-ink">{pricePreview}</span></p>}
      </FormSection>

      <FormSection title="Pickup location" description="The city and area appear on the public listing, with an approximate map area if you set a pickup point.">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="locationCity" name="locationCity" label="City" placeholder="e.g. Lalitpur"
            value={values.locationCity} onChange={handleChange} error={errors.locationCity} />
          <TextField id="locationArea" name="locationArea" label="Area (optional)" placeholder="e.g. Jawalakhel"
            value={values.locationArea} onChange={handleChange} error={errors.locationArea} />
        </div>
        <TextField id="pickupInstructions" name="pickupInstructions" label="Pickup instructions (optional)" multiline rows={3}
          hint="Private: shared with the renter once you confirm a booking."
          value={values.pickupInstructions} onChange={handleChange} error={errors.pickupInstructions} />
        <div>
          <h3 className="text-sm font-medium">Pickup point on the map (optional)</h3>
          <div className="mt-2">
            <PickupPointPicker
              value={{ latitude: values.pickupLatitude, longitude: values.pickupLongitude }}
              onChange={(next) => {
                setValues((previous) => ({ ...previous, pickupLatitude: next.latitude, pickupLongitude: next.longitude }));
                setErrors((previous) => ({ ...previous, pickupLatitude: undefined, pickupLongitude: undefined }));
              }}
              errors={{ latitude: errors.pickupLatitude, longitude: errors.pickupLongitude }}
            />
          </div>
        </div>
        <TextField id="pickupAddress" name="pickupAddress" label="Pickup address (optional)" placeholder="e.g. Gate 2, Jawalakhel Chowk"
          hint="Private: shared with the renter once you confirm a booking."
          value={values.pickupAddress} onChange={handleChange} error={errors.pickupAddress} />
      </FormSection>

      <FormSection title="Specifications" description="Optional details such as power, capacity or what is in the box.">
        {values.specifications.length > 0 && (
          <ul className="space-y-2">
            {values.specifications.map((spec, index) => (
              // Rows have no stable id until saved; index keys are fine for this short, local list.
              <li key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <TextField id={`spec-name-${index}`} label={index === 0 ? 'Name' : <span className="sr-only">Name</span>}
                  placeholder="e.g. Power" value={spec.name} onChange={(event) => updateSpec(index, 'name', event.target.value)} />
                <TextField id={`spec-value-${index}`} label={index === 0 ? 'Value' : <span className="sr-only">Value</span>}
                  placeholder="e.g. 600 W" value={spec.value} onChange={(event) => updateSpec(index, 'value', event.target.value)} />
                <button type="button" onClick={() => setField('specifications', values.specifications.filter((_, i) => i !== index))}
                  className="mb-2 text-sm font-medium text-danger hover:underline">
                  Remove<span className="sr-only"> specification {index + 1}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {errors.specifications && <p className="text-sm text-danger" role="alert">{errors.specifications}</p>}
        <button type="button" disabled={values.specifications.length >= MAX_SPECS}
          onClick={() => setField('specifications', [...values.specifications, { name: '', value: '' }])}
          className="text-sm font-medium text-forest underline underline-offset-4 disabled:text-sage disabled:no-underline">
          Add a specification
        </button>
      </FormSection>

      {!isEdit && (
        <FormSection title="Photos" description="Clear photos of the actual item. The first photo is the cover.">
          <PhotoPicker files={photos} onChange={setPhotos} problems={photoProblems} onProblems={setPhotoProblems} disabled={saving} />
        </FormSection>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-6">
        <button type="submit" disabled={saving}
          className="rounded bg-forest px-5 py-2.5 font-medium text-on-primary hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-60">
          {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save as draft'}
        </button>
        <Link to="/owner/listings" className="text-sm font-medium text-sage underline underline-offset-4 hover:text-ink">
          {isEdit ? 'Back to my listings' : 'Cancel'}
        </Link>
      </div>
    </form>
  );
}

function StatusPanel({ listing, onChanged }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-y border-line py-4">
      <div>
        <p className="text-sm text-sage">Status</p>
        <p className={`font-medium ${listing.status === 'suspended' ? 'text-danger' : ''}`}>{STATUS_LABELS[listing.status]}</p>
        <p className="text-sm text-sage">{STATUS_DESCRIPTIONS[listing.status]}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {listing.status === 'active' && (
          <Link to={`/equipment/${listing.id}`} className="text-sm font-medium text-forest underline underline-offset-4">
            View public page
          </Link>
        )}
        <ListingStatusControl
          listing={listing}
          imageCount={listing.images.length}
          openBookingCount={listing.openBookingCount}
          onChanged={onChanged}
        />
      </div>
    </div>
  );
}

export default function ListingFormPage() {
  const { id } = useParams();
  const location = useLocation();
  const isEdit = Boolean(id);
  const [flash] = useState(location.state?.flash ?? null);
  const [statusMessage, setStatusMessage] = useState(null);

  const categories = useAsync((signal) => listCategories({ signal }), []);
  const listing = useAsync((signal) => (isEdit ? getEquipment(id, { signal }) : Promise.resolve(null)), [id]);

  const error = categories.error ?? listing.error;
  // Wait for BOTH requests: categories can arrive before the listing, and the edit form
  // needs the listing (rendering without it crashed when categories won the race).
  const waiting = (!categories.data && !categories.error) || (isEdit && !listing.data && !listing.error);

  let body;
  if (waiting) {
    body = <p role="status" className="text-sage">Loading…</p>;
  } else if (error && (!categories.data || (isEdit && !listing.data))) {
    body = (
      <div role="alert">
        <p className="font-medium text-danger">{error.status === 404 ? 'This listing does not exist.' : 'The listing could not be loaded.'}</p>
        <p className="mt-1 text-sm text-sage">{error.message}</p>
        <Link to="/owner/listings" className="mt-3 inline-block text-sm font-medium text-forest underline underline-offset-4">Back to my listings</Link>
      </div>
    );
  } else if (isEdit && !listing.data.viewerCanManage) {
    body = <p role="alert" className="text-danger">You can only edit your own listings.</p>;
  } else {
    const current = listing.data;
    body = (
      <div className="space-y-6">
        {current && (
          <>
            <StatusPanel
              listing={current}
              onChanged={(result) => {
                listing.setData(result.listing);
                setStatusMessage({
                  tone: 'success',
                  text: result.listing.status === 'active'
                    ? 'Listing published. It now appears in search.'
                    : `Listing deactivated.${result.openBookingCount > 0 ? ` Its ${result.openBookingCount} open booking(s) were kept.` : ''}`,
                });
              }}
            />
            <FormMessage tone={statusMessage?.tone}>{statusMessage?.text}</FormMessage>
            <section className="grid gap-4 md:grid-cols-[14rem_1fr] md:gap-8">
              <div>
                <h2 className="font-semibold">Photos</h2>
                <p className="mt-1 text-sm text-sage">Changes are saved straight away. The first photo is the cover.</p>
              </div>
              <PhotoManager
                listingId={current.id}
                images={current.images}
                isActive={current.status === 'active'}
                onImagesChange={(images) => listing.setData((previous) => ({ ...previous, images }))}
              />
            </section>
          </>
        )}
        <ListingForm
          key={current?.id ?? 'new'}
          categories={categories.data}
          listing={current}
          onSaved={(updated) => listing.setData(updated)}
        />
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <p className="text-sm">
        <Link to="/owner/listings" className="text-sage hover:text-ink">My listings</Link>
        <span className="text-sage"> / </span>
        <span>{isEdit ? 'Edit listing' : 'New listing'}</span>
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">
        {isEdit ? listing.data?.title ?? 'Edit listing' : 'New listing'}
      </h1>
      {listing.data?.isDemoData && (
        <p className="mt-2 text-sm text-warn">Demo listing created by the development seed script.</p>
      )}
      <div className="mt-4">
        <FormMessage tone={flash?.tone}>{flash?.text}</FormMessage>
      </div>
      <div className="mt-6">{body}</div>
    </div>
  );
}
