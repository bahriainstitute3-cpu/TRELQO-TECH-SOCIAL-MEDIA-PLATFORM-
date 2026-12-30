'use client';

import { BodyPortal } from './BodyPortal';
import { MySales } from './MySales';
import './marketplace.css';
import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';
import { WhatsAppForm } from './WhatsAppForm';

import { FormEvent, useEffect, useMemo, useState, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CartItem,
  OrderRecord,
  PRODUCT_CATEGORIES,
  ProductRecord,
  ProductReview,
  safeHttpUrl,
} from '../lib/types';
import { COUNTRIES, DEFAULT_COUNTRY } from '../lib/countries';
import { matchesExactCatalogLocation } from '../lib/catalog-location';
import { catalogSaveErrorMessage, removeCatalogMedia, uploadCatalogMedia } from '../lib/catalog-media';
import { responsiveImageSizes, responsiveImageSrcSet } from '../lib/media-variants';
import { whatsappChatUrl } from '../lib/whatsapp-url';

type OrderSellerContact = {
  userId: string;
  name: string;
  username: string;
  whatsappPhones: string[];
  itemLines: string[];
  dmSent: boolean;
};

type OrderFollowup = {
  orderNumber: string;
  total: number;
  city: string;
  contacts: OrderSellerContact[];
};

type Props = {
  db: SupabaseClient;
  userId: string;
  isAdmin: boolean;
  userCity: string;
  userCountry: string;
  cityDetecting: boolean;
  onDetectCity: () => void;
  onCityChange: (city: string) => void;
  onCountryChange: (country: string) => void;
  onOpenConversation: (conversationId: string, status: 'accepted' | 'pending') => void;
  savedProductIds: Set<string>;
  onToggleSaveProduct: (productId: string) => Promise<void>;
  onNotify: (msg: string) => void;
  initialSearch?: string;
  initialProductId?: string;
};

export function MarketplaceSection({
  db,
  userId,
  isAdmin,
  userCity,
  userCountry,
  cityDetecting,
  onDetectCity,
  onCityChange,
  onCountryChange,
  onOpenConversation,
  savedProductIds,
  onToggleSaveProduct,
  onNotify,
  initialSearch = '',
  initialProductId = '',
}: Props) {
  const [tab, setTab] = useState<'browse' | 'cart' | 'orders'>('browse');
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [area, setArea] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  const [selectedProduct, setSelectedProduct] = useState<ProductRecord | null>(null);
  const [activeImage, setActiveImage] = useState(0);
  const [selSize, setSelSize] = useState('');
  const [selColor, setSelColor] = useState('');
  const [qty, setQty] = useState(1);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [offers, setOffers] = useState<Record<string, any>[]>([]);
  const [offerAmount, setOfferAmount] = useState('');
  const [offerMessage, setOfferMessage] = useState('');

  const [productFormOpen, setProductFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [orderFollowup, setOrderFollowup] = useState<OrderFollowup | null>(null);
  const [sendingOrderDm, setSendingOrderDm] = useState('');

  const openedLinkRef = useRef('');
  async function loadAll() {
    if (!products.length) setLoading(true);
    const [pRes, cRes, oRes] = await Promise.all([
      db.from('products').select('*').eq('review_status', 'approved').order('created_at', { ascending: false }),
      db.from('carts').select('*').eq('user_id', userId),
      db.from('orders').select('*, order_items(*)').eq('user_id', userId).order('created_at', { ascending: false }),
    ]);
    if (pRes.error) onNotify(`Marketplace load failed: ${pRes.error.message}`);
    const prodList = (pRes.data ?? []) as ProductRecord[];
    setProducts(prodList);
    if (initialProductId && openedLinkRef.current !== initialProductId) {
      openedLinkRef.current = initialProductId;
      const target = prodList.find(item => item.id === initialProductId);
      if (target) void openProduct(target);
    }

    if (cRes.error) onNotify(`Cart load failed: ${cRes.error.message}`);
    else {
      const prodMap = new Map(prodList.map(p => [p.id, p]));
      setCart(((cRes.data ?? []) as CartItem[]).map(item => ({ ...item, product: prodMap.get(item.product_id) })));
    }

    if (oRes.error) onNotify(`Orders load failed: ${oRes.error.message}`);
    else {
      const rows = (oRes.data ?? []) as (OrderRecord & { order_items?: OrderRecord['items'] })[];
      setOrders(rows.map(r => ({ ...r, items: r.order_items ?? [] })));
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, [userId, initialProductId]);

  async function openProduct(product: ProductRecord) {
    setSelectedProduct(product);
    setActiveImage(0);
    setSelSize(product.sizes[0] ?? '');
    setSelColor(product.colors[0] ?? '');
    setQty(1);
    setReviewText('');
    setReviewRating(5);
    setOfferAmount('');
    setOfferMessage('');
    const { data: offerRows } = await db.from('marketplace_offers').select('*').eq('product_id', product.id).order('created_at', { ascending: false });
    setOffers((offerRows ?? []) as Record<string, any>[]);
    const { data, error } = await db
      .from('product_reviews')
      .select('*')
      .eq('product_id', product.id)
      .order('created_at', { ascending: false });
    if (error) {
      setReviews([]);
      return;
    }
    const rows = (data ?? []) as ProductReview[];
    const userIds = [...new Set(rows.map(r => r.user_id))];
    const profRes = userIds.length
      ? await db.from('profiles').select('id,name').in('id', userIds)
      : { data: [] };
    const nameMap = new Map(((profRes.data ?? []) as { id: string; name: string }[]).map(p => [p.id, p.name]));
    setReviews(rows.map(r => ({ ...r, reviewer_name: nameMap.get(r.user_id) ?? 'Member' })));
  }

  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  function say(text: string) { setToast(text); onNotify(text); }

  async function addToCart(product: ProductRecord, quantity = 1, size = '', color = '') {
    if (product.availability_status === 'out_of_stock' || product.availability_status === 'discontinued') {
      say('This product is currently unavailable.');
      return;
    }
    const chosenSize = size || product.sizes[0] || '';
    const chosenColor = color || product.colors[0] || '';
    const existing = cart.find(
      item => item.product_id === product.id && item.selected_size === chosenSize && item.selected_color === chosenColor,
    );
    const { error } = await db.from('carts').upsert({
      user_id: userId,
      product_id: product.id,
      quantity: Math.min(99, (existing?.quantity ?? 0) + quantity),
      selected_size: chosenSize,
      selected_color: chosenColor,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,product_id,selected_size,selected_color' });
    if (error) {
      say(`Add to cart failed: ${error.message}`);
      return;
    }
    await loadAll();
    setSelectedProduct(null);
    setShowMine(false);
    setTab('cart');
    say(`Added "${product.name}" to cart.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function updateCartQty(item: CartItem, nextQty: number) {
    if (nextQty <= 0) {
      const { error } = await db.from('carts').delete().eq('id', item.id);
      if (error) onNotify(error.message);
      else await loadAll();
      return;
    }
    const { error } = await db.from('carts').update({ quantity: Math.min(99, nextQty), updated_at: new Date().toISOString() }).eq('id', item.id);
    if (error) onNotify(error.message);
    else await loadAll();
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checkoutBusy) return;
    const fd = new FormData(event.currentTarget);
    setCheckoutBusy(true);
    try {
      const orderedCart = cart.filter(item => item.product).map(item => ({
        owner: item.product!.owner,
        whatsapp_phone: item.product!.whatsapp_phone,
        itemLine: `${item.product!.name} × ${item.quantity}${item.selected_size ? `, size ${item.selected_size}` : ''}${item.selected_color ? `, color ${item.selected_color}` : ''}`,
      }));
      const { data: orderId, error } = await db.rpc('place_order', {
        ship_name: String(fd.get('ship_name') ?? '').trim(),
        ship_phone: String(fd.get('ship_phone') ?? '').trim(),
        ship_address: String(fd.get('ship_address') ?? '').trim(),
        ship_city: String(fd.get('ship_city') ?? '').trim(),
        pay_method: String(fd.get('pay_method') ?? 'cod'),
        order_notes: String(fd.get('notes') ?? '').trim(),
      });
      if (error) {
        say(`Checkout failed: ${error.message}`);
        return;
      }
      let orderNumber = String(orderId ?? 'Order reference pending');
      let placedTotal = cartSubtotal + cartDelivery;
      if (typeof orderId === 'string') {
        const { data: orderRow } = await db.from('orders').select('order_number,total').eq('id', orderId).maybeSingle();
        if (orderRow) {
          orderNumber = orderRow.order_number;
          placedTotal = Number(orderRow.total);
        }
      }
      const ownerIds = [...new Set(orderedCart.map(item => item.owner))];
      const profilesResult = ownerIds.length
        ? await db.from('profiles').select('id,name,username').in('id', ownerIds)
        : { data: [], error: null };
      const sellerProfiles = new Map(((profilesResult.data ?? []) as { id: string; name: string; username: string }[]).map(item => [item.id, item]));
      const groupedContacts = new Map<string, OrderSellerContact>();
      orderedCart.forEach(item => {
        const seller = sellerProfiles.get(item.owner);
        const current = groupedContacts.get(item.owner) ?? {
          userId: item.owner,
          name: seller?.name ?? 'Seller',
          username: seller?.username ?? '',
          whatsappPhones: [],
          itemLines: [],
          dmSent: false,
        };
        current.itemLines.push(item.itemLine);
        if (item.whatsapp_phone && !current.whatsappPhones.includes(item.whatsapp_phone)) current.whatsappPhones.push(item.whatsapp_phone);
        groupedContacts.set(item.owner, current);
      });
      const shippingCity = String(fd.get('ship_city') ?? '').trim();
      setOrderFollowup({ orderNumber, total: placedTotal, city: `${shippingCity}${userCountry ? `, ${userCountry}` : ''}`, contacts: [...groupedContacts.values()] });
      say('Order placed. Choose how to send its summary to the seller.');
      setTab('orders');
      await loadAll();
    } catch (error) {
      say(`Checkout failed: ${error instanceof Error ? error.message : 'Please try again.'}`);
    } finally {
      setCheckoutBusy(false);
    }
  }

  function orderMessage(contact: OrderSellerContact, followup = orderFollowup) {
    if (!followup) return '';
    return [
      `Qlipzagram order ${followup.orderNumber}`,
      `Items: ${contact.itemLines.join('; ')}`,
      `Delivery location: ${followup.city}`,
      `Order total: Rs ${followup.total.toLocaleString()}`,
      'Please confirm this order.',
    ].join('\n');
  }

  async function sendOrderToSellerByDm(contact: OrderSellerContact) {
    if (contact.userId === userId || sendingOrderDm) return;
    setSendingOrderDm(contact.userId);
    try {
      const { data: conversationId, error: conversationError } = await db.rpc('start_conversation', {
        other_user: contact.userId,
        about_listing: null,
      });
      if (conversationError) throw conversationError;
      if (typeof conversationId !== 'string' || !conversationId) throw new Error('Could not open a Qlipzagram conversation with this seller.');
      const { error: sendError } = await db.from('messages').insert({
        conversation_id: conversationId,
        sender: userId,
        content: orderMessage(contact),
        message_type: 'text',
      });
      if (sendError) throw sendError;
      const { data: member } = await db.from('conversation_members').select('status')
        .eq('conversation_id', conversationId).eq('user_id', userId).maybeSingle();
      setOrderFollowup(current => current ? {
        ...current,
        contacts: current.contacts.map(item => item.userId === contact.userId ? { ...item, dmSent: true } : item),
      } : current);
      onNotify(`Order summary sent to @${contact.username || contact.name} in Qlipzagram Messages.`);
      onOpenConversation(conversationId, member?.status === 'pending' ? 'pending' : 'accepted');
    } catch (error) {
      onNotify(error instanceof Error ? `Could not send the order DM: ${error.message}` : 'Could not send the order DM. Try WhatsApp instead.');
    } finally {
      setSendingOrderDm('');
    }
  }

  async function cancelOrder(orderId: string) {
    if (!window.confirm('Cancel this order?')) return;
    const { error } = await db.rpc('cancel_own_order', { target_order: orderId });
    if (error) onNotify(error.message);
    else {
      onNotify('Order cancelled.');
      await loadAll();
    }
  }

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProduct) return;
    const { error } = await db.from('product_reviews').upsert({
      product_id: selectedProduct.id,
      user_id: userId,
      rating: reviewRating,
      review_text: reviewText.trim(),
    }, { onConflict: 'product_id,user_id' });
    if (error) onNotify(error.message);
    else {
      onNotify('Review saved.');
      setReviewText('');
      await openProduct(selectedProduct);
    }
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) return;
    setSubmitting(true);
    const uploadedPaths: string[] = [];
    try {
      const formEl = event.currentTarget;
      const fd = new FormData(formEl);
      const imageInput = formEl.querySelector<HTMLInputElement>('input[name="product_images"]');
      const videoInput = formEl.querySelector<HTMLInputElement>('input[name="product_video"]');
      const urlCount = String(fd.get('images_text') ?? '').split(/\r?\n/).filter(line => safeHttpUrl(line)).length;
      const imageCount = (imageInput?.files?.length ?? 0) + urlCount;
      if (imageCount > 5 || (!imageCount && !editingProduct?.images.length)) throw new Error('Add 1 to 5 product images.');
      const imageUpload = await uploadCatalogMedia(db, imageInput?.files ?? [], 'products', userId);
      uploadedPaths.push(...imageUpload.paths);
      const videoUpload = await uploadCatalogMedia(db, videoInput?.files ?? [], 'products', userId);
      uploadedPaths.push(...videoUpload.paths);
      const uploadedImages = imageUpload.urls;
      const uploadedVideos = videoUpload.urls;

      const manualImages = String(fd.get('images_text') ?? '')
        .split(/\r?\n/)
        .map(line => safeHttpUrl(line))
        .filter((u): u is string => Boolean(u));
      const images = [...manualImages, ...uploadedImages];
      const videoUrl = uploadedVideos[0] || editingProduct?.video_url || null;

      const specs: Record<string, string> = {};
      String(fd.get('specifications') ?? '').split(/\r?\n/).forEach(line => {
        const idx = line.indexOf(':');
        if (idx > 0) {
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim();
          if (k && v) specs[k] = v;
        }
      });

      const discountRaw = String(fd.get('discount_price') ?? '').trim();
      const variationsRaw = String(fd.get('variations') ?? '').trim();
      const variations = variationsRaw
        ? variationsRaw.split(',').map(pair => {
          const [label, value] = pair.split(':').map(s => s.trim());
          return { label: label || 'Option', value: value || pair.trim() };
        })
        : [];

      const payload = {
        owner: userId,
        name: String(fd.get('name') ?? '').trim(),
        description: String(fd.get('description') ?? '').trim(),
        category: String(fd.get('category') ?? 'Other'),
        subcategory: String(fd.get('subcategory') ?? '').trim(),
        images: images.length ? images : (editingProduct?.images ?? []),
        video_url: videoUrl ?? editingProduct?.video_url ?? null,
        price: Number(fd.get('price') ?? 0),
        discount_price: discountRaw ? Number(discountRaw) : null,
        stock_quantity: Math.max(0, Math.floor(Number(fd.get('stock_quantity') ?? 0))),
        condition: String(fd.get('condition') ?? 'new'),
        brand: String(fd.get('brand') ?? '').trim(),
        sku: String(fd.get('sku') ?? '').trim(),
        variations,
        sizes: String(fd.get('sizes') ?? '').split(',').map(s => s.trim()).filter(Boolean),
        colors: String(fd.get('colors') ?? '').split(',').map(s => s.trim()).filter(Boolean),
        delivery_charges: Math.max(0, Number(fd.get('delivery_charges') ?? 0)),
        return_policy: String(fd.get('return_policy') ?? '').trim() || '7-day easy return',
        specifications: specs,
        location: String(fd.get('location') ?? '').trim(),
        city: String(fd.get('city') ?? userCity).trim(),
        country: String(fd.get('country') ?? userCountry).trim(),
        whatsapp_phone: String(fd.get('whatsapp_phone') ?? '').trim(),
        availability_status: String(fd.get('availability_status') ?? 'in_stock'),
        updated_at: new Date().toISOString(),
      };

      const { error } = editingProduct
        ? await db.from('products').update(payload).eq('id', editingProduct.id)
        : await db.from('products').insert(payload);
      if (error) throw error;
      onNotify(editingProduct ? 'Product updated.' : 'Product sent to admin. It goes live after approval.');
      setProductFormOpen(false);
      setEditingProduct(null);
      await loadAll();
    } catch (error) {
      await removeCatalogMedia(db, uploadedPaths);
      onNotify(catalogSaveErrorMessage(error, 'Failed to save product.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function deleteProduct(product: ProductRecord) {
    if ((product.owner !== userId && !isAdmin) || !window.confirm(`Delete product "${product.name}"?`)) return;
    const { error } = isAdmin && product.owner !== userId
      ? await db.rpc('admin_delete_content', { target_type: 'product', target_id: product.id, reason: 'Deleted from Marketplace' })
      : await db.from('products').delete().eq('id', product.id).eq('owner', userId);
    if (error) onNotify(error.message);
    else {
      onNotify('Product deleted.');
      setSelectedProduct(null);
      await loadAll();
    }
  }

  async function submitOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProduct) return;
    const { error } = await db.rpc('create_marketplace_offer', {
      target_product: selectedProduct.id,
      offer_amount: Number(offerAmount),
      offer_message: offerMessage.trim(),
    });
    if (error) { onNotify(`Offer failed: ${error.message}`); return; }
    setOfferAmount(''); setOfferMessage('');
    onNotify('Offer sent to the seller.');
    await openProduct(selectedProduct);
  }

  async function respondOffer(offerId: string, action: string, counterAmount?: number) {
    const { error } = await db.rpc('respond_marketplace_offer', {
      target_offer: offerId, action, counter_amount: counterAmount ?? null, response: '',
    });
    if (error) { onNotify(error.message); return; }
    onNotify(`Offer ${action}.`);
    if (selectedProduct) await openProduct(selectedProduct);
  }

  const [myProducts, setMyProducts] = useState<(ProductRecord & { views?: number; review_status?: string })[]>([]);
  const [showMine, setShowMine] = useState(false);
  const [showSales, setShowSales] = useState(false);
  async function openMine() {
    setShowMine(true);
    const { data, error } = await db.from('products').select('*').eq('owner', userId).order('created_at', { ascending: false });
    if (error) onNotify(error.message);
    setMyProducts(data ?? []);
  }
  useEffect(() => {
    if (selectedProduct && selectedProduct.owner !== userId) void db.rpc('record_product_view', { p_product: selectedProduct.id }).then(() => {});
  }, [selectedProduct?.id]);

  useEffect(() => { if (productFormOpen) window.scrollTo({ top: 0 }); }, [productFormOpen]);

  async function messageSeller(product: ProductRecord) {
    const { data: conversationId, error } = await db.rpc('start_conversation', { other_user: product.owner, about_listing: null });
    if (error || typeof conversationId !== 'string') { onNotify(error?.message ?? 'Could not open the seller conversation.'); return; }
    const productUrl = `${window.location.origin}/?view=%2Fmarketplace&product=${encodeURIComponent(product.id)}`;
    const { error: sendError } = await db.from('messages').insert({
      conversation_id: conversationId, sender: userId,
      content: `Hello, I’m interested in “${product.name}” (Rs ${Number(product.discount_price ?? product.price).toLocaleString()}). Product: ${productUrl}`,
      message_type: 'text',
    });
    if (sendError) onNotify(sendError.message);
    const { data: member } = await db.from('conversation_members').select('status').eq('conversation_id', conversationId).eq('user_id', userId).maybeSingle();
    onOpenConversation(conversationId, member?.status === 'pending' ? 'pending' : 'accepted');
  }

  async function reportProduct(product: ProductRecord) {
    const reason = window.prompt('Why are you reporting this product?');
    if (!reason?.trim()) return;
    const { error } = await db.from('reports').insert({ reporter_id: userId, target_type: 'product', target_id: product.id, reported_user_id: product.owner, reason: reason.trim().slice(0, 500) });
    onNotify(error ? `Report failed: ${error.message}` : 'Product report sent to Qlipzagram moderation.');
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = products.filter(p => {
      if (userCity && !matchesExactCatalogLocation(p, userCity, userCountry)) return false;
      if (p.availability_status === 'out_of_stock' || p.availability_status === 'discontinued') return false;
      if (p.availability_status === 'in_stock' && p.stock_quantity <= 0) return false;
      if (category && p.category !== category) return false;
      const effectivePrice = p.discount_price ?? p.price;
      if (maxPrice && effectivePrice > Number(maxPrice)) return false;
      if (minPrice && effectivePrice < Number(minPrice)) return false;
      if (area.trim() && !`${p.location ?? ''} ${p.city}`.toLowerCase().includes(area.trim().toLowerCase())) return false;
      if (q && !`${p.name} ${p.description} ${p.brand} ${p.category} ${p.subcategory} ${p.city}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (sortBy === 'price_asc') list = [...list].sort((a, b) => (a.discount_price ?? a.price) - (b.discount_price ?? b.price));
    else if (sortBy === 'price_desc') list = [...list].sort((a, b) => (b.discount_price ?? b.price) - (a.discount_price ?? a.price));
    return list;
  }, [products, search, category, maxPrice, minPrice, area, sortBy, userCity, userCountry]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => {
    if (!item.product) return sum;
    return sum + (item.product.discount_price ?? item.product.price) * item.quantity;
  }, 0);
  const cartDelivery = cart.reduce((sum, item) => sum + (item.product?.delivery_charges ?? 0), 0);
  const cartHasDifferentCity = Boolean(userCity) && cart.some(item => item.product && (
    item.product.city.trim().toLowerCase() !== userCity.trim().toLowerCase()
    || item.product.country.trim().toLowerCase() !== userCountry.trim().toLowerCase()
  ));

  return (
    <section className={`stack marketplace-section ${productFormOpen ? 'selling' : ''} ${showMine ? 'viewing-mine' : ''}`}>
      <header className="mk-hero"><h2>Marketplace</h2><p>Discover amazing products</p><span aria-hidden="true">🛍️</span></header>
      <div className="mk-tabs">
        <button type="button" className={tab === 'browse' ? 'active' : ''} onClick={() => setTab('browse')}>Shop</button>
        <button type="button" className={tab === 'cart' ? 'active' : ''} onClick={() => setTab('cart')}>Cart ({cartCount})</button>
        <button type="button" className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}>Orders ({orders.length})</button>
        {userId && <button type="button" onClick={() => void openMine()}>My products</button>}
        {userId && <button type="button" onClick={() => setShowSales(true)}>My sales</button>}
      </div>
      {userId && !productFormOpen && <BodyPortal><button type="button" className="listing-fab" onClick={() => { setEditingProduct(null); setProductFormOpen(true); }}><i aria-hidden="true">＋</i><span>Sell</span></button></BodyPortal>}

      {tab === 'browse' && (
        <>
          <div className="mk-search">
            <FormInput value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products, brands…" aria-label="Search products" />
            <button type="button" aria-label="Filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(open => !open)}>⚙{(userCity || area || minPrice || maxPrice) && <b />}</button>
          </div>
          {filtersOpen && <div className="mk-filters">
            <FormSelect aria-label="Country" value={userCountry || DEFAULT_COUNTRY} onChange={e => onCountryChange(e.target.value)}>
              {COUNTRIES.map(country => <option key={country.code} value={country.name}>{country.name}</option>)}
            </FormSelect>
            <FormInput aria-label="City" value={userCity} onChange={e => onCityChange(e.target.value)} placeholder="City" maxLength={80} />
            <FormInput aria-label="Area" value={area} onChange={e => setArea(e.target.value)} placeholder="Area / location" maxLength={80} />
            <button type="button" disabled={cityDetecting} onClick={onDetectCity}>{cityDetecting ? 'Detecting…' : '📍 Use my location'}</button>
            <FormInput type="number" min="0" value={minPrice} onChange={e => setMinPrice(e.target.value)} placeholder="Min price (Rs)" aria-label="Min price" />
            <FormInput type="number" min="0" value={maxPrice} onChange={e => setMaxPrice(e.target.value)} placeholder="Max price (Rs)" aria-label="Max price" />
            <FormSelect value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort products">
              <option value="newest">Newest</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </FormSelect>
            <button type="button" onClick={() => { setMinPrice(''); setMaxPrice(''); setArea(''); setSearch(''); setCategory(''); onCityChange(''); }}>Clear all</button>
          </div>}
          <div className="market-cats">
            {['', ...PRODUCT_CATEGORIES].map(c => <button key={c} type="button" className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>{c || 'All'}</button>)}
          </div>
          {loading ? <p className="muted">Loading marketplace…</p> : !filteredProducts.length ? (
            <div className="card empty-state"><span className="empty-icon">▦</span><h2>{userCity ? `No products available in ${userCity}, ${userCountry}` : 'No products available yet'}</h2><p className="muted">{userCity ? 'There are no available products for this city right now. Try another city or check again later.' : 'No available products match your search right now.'}</p></div>
          ) : (
            <div className="catalog-grid">
              {filteredProducts.map(product => {
                const discountPct = product.discount_price && product.price > 0
                  ? Math.round(((product.price - product.discount_price) / product.price) * 100)
                  : 0;
                const saved = savedProductIds.has(product.id);
                return (
                  <article className="card product-card" key={product.id}>
                    <div className="catalog-media" role="button" tabIndex={0} onClick={() => void openProduct(product)} onKeyDown={e => { if (e.key === 'Enter') void openProduct(product); }}>
                      {product.images[0] ? <img src={product.images[0]} srcSet={responsiveImageSrcSet(product.images[0])} sizes={responsiveImageSizes()} alt={product.name} loading="lazy" decoding="async" /> : <span>No image</span>}
                      <button type="button" className={`mk-heart ${saved ? 'active' : ''}`} aria-label={saved ? 'Unsave product' : 'Save product'} onClick={e => { e.stopPropagation(); void onToggleSaveProduct(product.id); }}>{saved ? '♥' : '♡'}</button>
                    </div>
                    <div className="catalog-body">
                      <span className="eyebrow">{product.category}</span>
                      <h3 onClick={() => void openProduct(product)} style={{ cursor: 'pointer' }}>{product.name}</h3>
                      <div className="price-row">
                        <span className="price-now">Rs {Number(product.discount_price ?? product.price).toLocaleString()}</span>
                        {product.discount_price !== null && <span className="price-old">Rs {Number(product.price).toLocaleString()}</span>}
                        {discountPct > 0 && <span className="mk-off">{discountPct}% OFF</span>}
                      </div>
                      <span className="muted small">{product.city} · {product.stock_quantity > 0 ? `${product.stock_quantity} in stock` : product.availability_status.replace(/_/g, ' ')}</span>
                      <span className="muted small">{Number(product.delivery_charges) ? `Delivery Rs ${Number(product.delivery_charges).toLocaleString()}` : '🚚 Free Delivery'}</span>
                      <div className="catalog-actions">
                        <button type="button" className="button button-small grow" disabled={product.availability_status === 'out_of_stock' || product.availability_status === 'discontinued'} onClick={() => void addToCart(product)}>
                          Add to cart
                        </button>
                        <button type="button" className="button button-small grow mk-buy" disabled={product.owner === userId || product.availability_status === 'out_of_stock' || product.availability_status === 'discontinued'} onClick={() => void addToCart(product)}>
                          Buy now
                        </button>
                        <button type="button" className={`icon-button ${saved ? 'active' : ''}`} aria-label={saved ? 'Unsave product' : 'Save product'} onClick={() => void onToggleSaveProduct(product.id)}>
                          {saved ? '♥' : '♡'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === 'cart' && (
        <div className="card stack">
          <h2>Your Cart</h2>
          {!cart.length ? <p className="muted">Your cart is empty.</p> : (
            <>
              {cart.map(item => (
                <div className="cart-row" key={item.id}>
                  {item.product?.images[0] && <img src={item.product.images[0]} srcSet={responsiveImageSrcSet(item.product.images[0])} sizes="64px" alt={item.product.name} loading="lazy" decoding="async" />}
                  <div className="grow">
                    <strong>{item.product?.name ?? 'Unavailable product'}</strong>
                    <div className="muted small">
                      {item.selected_size ? `Size: ${item.selected_size} · ` : ''}
                      {item.selected_color ? `Color: ${item.selected_color} · ` : ''}
                      Rs {Number(item.product?.discount_price ?? item.product?.price ?? 0).toLocaleString()}
                      {item.product && <> · Delivery Rs {Number(item.product.delivery_charges).toLocaleString()}</>}
                    </div>
                  </div>
                  <div className="qty-control">
                    <button type="button" onClick={() => void updateCartQty(item, item.quantity - 1)}>−</button>
                    <span>{item.quantity}</span>
                    <button type="button" onClick={() => void updateCartQty(item, item.quantity + 1)}>+</button>
                  </div>
                  <button type="button" className="text-button danger" onClick={() => void updateCartQty(item, 0)}>Remove</button>
                </div>
              ))}
              <div className="spec-table">
                {cartHasDifferentCity && <p className="status-message" role="alert">Your cart contains products from another city. Please check the delivery address before placing the order; delivery charges are calculated by product.</p>}
                <div className="spec-row"><span>Subtotal</span><strong>Rs {cartSubtotal.toLocaleString()}</strong></div>
                <div className="spec-row"><span>Delivery charges</span><strong>Rs {cartDelivery.toLocaleString()}</strong></div>
                <div className="spec-row"><span>Total</span><strong className="price-now">Rs {(cartSubtotal + cartDelivery).toLocaleString()}</strong></div>
              </div>
              <AppForm className="stack" onSubmit={e => void submitCheckout(e)}>
                <h3>Checkout & Delivery Details</h3>
                <div className="form-grid-2">
                  <label className="field-label">Full name<FormInput name="ship_name" required minLength={2} maxLength={100} /></label>
                  <label className="field-label">Phone number<FormInput name="ship_phone" required minLength={7} maxLength={30} /></label>
                </div>
                <label className="field-label">Complete delivery address<FormTextarea name="ship_address" required minLength={5} maxLength={500} rows={2} /></label>
                <div className="form-grid-2">
                  <label className="field-label">Delivery city<FormInput name="ship_city" required defaultValue={userCity} maxLength={80} placeholder="City" /></label>
                  <label className="field-label">Payment method
                    <FormSelect name="pay_method" defaultValue="cod">
                      <option value="cod">Cash on Delivery</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </FormSelect>
                  </label>
                </div>
                <label className="field-label">Order notes (optional)<FormInput name="notes" maxLength={500} /></label>
                <button className="button self-start" type="submit" disabled={checkoutBusy}>{checkoutBusy ? 'Placing order…' : 'Place order'}</button>
              </AppForm>
            </>
          )}
        </div>
      )}

      {tab === 'orders' && (
        <div className="stack">
          {orderFollowup && <section className="card stack order-followup" aria-live="polite">
            <div className="row"><div className="grow"><span className="eyebrow">ORDER SUBMITTED</span><h2>{orderFollowup.orderNumber}</h2></div><button type="button" className="text-button" onClick={() => setOrderFollowup(null)}>Dismiss</button></div>
            <p className="muted small">Choose how to send the order summary to each seller. Your delivery address and phone number are not included in these messages.</p>
            {orderFollowup.contacts.map(contact => {
              const message = orderMessage(contact);
              return <div className="order-contact-row" key={contact.userId}>
                <div className="grow"><strong>{contact.username ? `@${contact.username}` : contact.name}</strong><small className="muted">{contact.itemLines.join(' · ')}</small></div>
                {contact.userId === userId
                  ? <span className="muted small">This is your product</span>
                  : <button type="button" className="button button-small" disabled={sendingOrderDm === contact.userId || contact.dmSent} onClick={() => void sendOrderToSellerByDm(contact)}>{contact.dmSent ? 'Sent in Qlipzagram DM' : sendingOrderDm === contact.userId ? 'Sending…' : 'Send in Qlipzagram DM'}</button>}
                {contact.whatsappPhones.map(phone => {
                  const url = whatsappChatUrl(phone, message);
                  return url ? <a className="button button-outline button-small" href={url} target="_blank" rel="noopener noreferrer" key={phone}>WhatsApp</a> : null;
                })}
                {!contact.whatsappPhones.some(phone => whatsappChatUrl(phone, message)) && <span className="muted tiny">No WhatsApp number</span>}
              </div>;
            })}
            <p className="muted tiny">The seller must accept a new Qlipzagram message request before replying. WhatsApp opens a prefilled message; tap Send in WhatsApp to send it.</p>
          </section>}
          {!orders.length ? <div className="card empty-state"><span className="empty-icon">▤</span><h2>No orders yet</h2><p className="muted">Your marketplace orders will appear here.</p></div> : orders.map(order => (
            <article className="card stack" key={order.id}>
              <div className="row">
                <div className="grow">
                  <span className="eyebrow">{order.order_number}</span>
                  <h3>Rs {Number(order.total).toLocaleString()}</h3>
                </div>
                <span className={`status-badge ${order.status}`}>{order.status}</span>
              </div>
              <div className="muted small">Deliver to: {order.shipping_name} · {order.shipping_city} · {order.payment_method.toUpperCase()}</div>
              {order.items?.map(item => (
                <div className="spec-row" key={item.id}>
                  <span>{item.product_name} × {item.quantity}{item.selected_size ? ` (${item.selected_size})` : ''}{item.selected_color ? ` · ${item.selected_color}` : ''}</span>
                  <strong>Rs {(Number(item.unit_price) * item.quantity).toLocaleString()}</strong>
                </div>
              ))}
              {['pending', 'confirmed'].includes(order.status) && (
                <button type="button" className="text-button danger self-start" onClick={() => void cancelOrder(order.id)}>Cancel order</button>
              )}
            </article>
          ))}
        </div>
      )}

      {toast && <BodyPortal><div className="mk-toast" role="status" onClick={() => setToast('')}>{toast}</div></BodyPortal>}
      {showSales && <MySales db={db} onNotify={onNotify} onClose={() => setShowSales(false)} />}

      {showMine && (
        <div className="mine-page" aria-label="My products">
          <div className="sell-head"><button type="button" aria-label="Back" onClick={() => setShowMine(false)}>←</button><h2>My products ({myProducts.length})</h2></div>
          {!myProducts.length && <p className="muted">You have not added any product yet.</p>}
          <div className="mine-grid">
            {myProducts.map(p => <button type="button" key={p.id} className="mine-card card" onClick={() => void openProduct(p)}>
              {p.images[0] ? <img src={p.images[0]} alt={p.name} loading="lazy" decoding="async" /> : <span className="mine-noimg">No image</span>}
              <strong>{p.name}</strong>
              <b>Rs {Number(p.discount_price ?? p.price).toLocaleString()}</b>
              <small>{p.review_status === 'approved' ? '🟢 Live' : p.review_status === 'rejected' ? '🔴 Rejected' : '🟡 Waiting for approval'} · 👁 {p.views ?? 0} views</small>
            </button>)}
          </div>
        </div>
      )}

      {selectedProduct && (
        <div className="modal-backdrop" role="presentation" onClick={() => setSelectedProduct(null)}>
          <section className="modal card detail-modal product-detail" role="dialog" aria-modal="true" aria-label={selectedProduct.name} onClick={e => e.stopPropagation()}>
            <div className="row">
              <div className="grow"><span className="eyebrow">{selectedProduct.category}{selectedProduct.subcategory ? ` · ${selectedProduct.subcategory}` : ''}</span><h2>{selectedProduct.name}</h2></div>
              {(selectedProduct.owner === userId || isAdmin) && (
                <>
                  <button type="button" className="button button-outline button-small" onClick={() => { setEditingProduct(selectedProduct); setSelectedProduct(null); setProductFormOpen(true); }}>Edit</button>
                  <button type="button" className="text-button danger" onClick={() => void deleteProduct(selectedProduct)}>Delete</button>
                </>
              )}
              <button type="button" className="icon-button" onClick={() => setSelectedProduct(null)}>×</button>
            </div>
            <div className="detail-grid">
              <div className="detail-gallery">
                {selectedProduct.images[activeImage]
                  ? <img src={selectedProduct.images[activeImage]} srcSet={responsiveImageSrcSet(selectedProduct.images[activeImage])} sizes={responsiveImageSizes()} alt={selectedProduct.name} />
                  : <div className="catalog-media">No image</div>}
                {selectedProduct.images.length > 1 && (
                  <div className="thumb-strip">
                    {selectedProduct.images.map((img, i) => (
                      <img key={img + i} src={img} srcSet={responsiveImageSrcSet(img)} sizes="58px" alt="" className={activeImage === i ? 'active' : ''} onClick={() => setActiveImage(i)} loading="lazy" decoding="async" />
                    ))}
                  </div>
                )}
                {selectedProduct.video_url && <video preload="none" controls playsInline src={selectedProduct.video_url} />}
              </div>
              <div className="stack">
                <div className="price-row">
                  <span className="price-now" style={{ fontSize: '1.5rem' }}>Rs {Number(selectedProduct.discount_price ?? selectedProduct.price).toLocaleString()}</span>
                  {selectedProduct.discount_price !== null && <span className="price-old">Rs {Number(selectedProduct.price).toLocaleString()}</span>}
                </div>
                <p>{selectedProduct.description}</p>
                <div className="spec-table">
                  {selectedProduct.brand && <div className="spec-row"><span>Brand</span><strong>{selectedProduct.brand}</strong></div>}
                  {selectedProduct.sku && <div className="spec-row"><span>SKU</span><strong>{selectedProduct.sku}</strong></div>}
                  <div className="spec-row"><span>Condition</span><strong>{selectedProduct.condition}</strong></div>
                  <div className="spec-row"><span>Stock</span><strong>{selectedProduct.stock_quantity}</strong></div>
                  <div className="spec-row"><span>Delivery</span><strong>Rs {Number(selectedProduct.delivery_charges).toLocaleString()}</strong></div>
                  <div className="spec-row"><span>Returns</span><strong>{selectedProduct.return_policy}</strong></div>
                  <div className="spec-row"><span>Location</span><strong>{selectedProduct.location ? `${selectedProduct.location}, ` : ''}{selectedProduct.city}, {selectedProduct.country}</strong></div>
                  {Object.entries(selectedProduct.specifications ?? {}).map(([k, v]) => (
                    <div className="spec-row" key={k}><span>{k}</span><strong>{v}</strong></div>
                  ))}
                </div>
                {!!selectedProduct.sizes.length && (
                  <div><p className="muted small">Size</p><div className="chip-row">{selectedProduct.sizes.map(s => <button type="button" key={s} className={`chip-btn ${selSize === s ? 'active' : ''}`} onClick={() => setSelSize(s)}>{s}</button>)}</div></div>
                )}
                {!!selectedProduct.colors.length && (
                  <div><p className="muted small">Color</p><div className="chip-row">{selectedProduct.colors.map(c => <button type="button" key={c} className={`chip-btn ${selColor === c ? 'active' : ''}`} onClick={() => setSelColor(c)}>{c}</button>)}</div></div>
                )}
                <div className="row">
                  <div className="qty-control">
                    <button type="button" onClick={() => setQty(q => Math.max(1, q - 1))}>−</button>
                    <span>{qty}</span>
                    <button type="button" onClick={() => setQty(q => Math.min(99, q + 1))}>+</button>
                  </div>
                  <button type="button" className="button grow" disabled={selectedProduct.availability_status === 'out_of_stock' || selectedProduct.availability_status === 'discontinued'} onClick={() => void addToCart(selectedProduct, qty, selSize, selColor)}>
                    Add to cart
                  </button>
                  <button type="button" className="button grow mk-buy" disabled={selectedProduct.owner === userId || selectedProduct.availability_status === 'out_of_stock' || selectedProduct.availability_status === 'discontinued'} onClick={() => void addToCart(selectedProduct, qty, selSize, selColor)}>
                    Buy now
                  </button>
                  <button type="button" className={`icon-button ${savedProductIds.has(selectedProduct.id) ? 'active' : ''}`} onClick={() => void onToggleSaveProduct(selectedProduct.id)}>
                    {savedProductIds.has(selectedProduct.id) ? '♥' : '♡'}
                  </button>
                </div>
              </div>
            </div>

            <div className="row"><button type="button" className="button button-outline" disabled={selectedProduct.owner === userId} onClick={() => void messageSeller(selectedProduct)}>Message seller</button><button type="button" className="text-button danger" disabled={selectedProduct.owner === userId} onClick={() => void reportProduct(selectedProduct)}>Report product</button></div>

            {!!offers.length && <div className="stack"><h3>Offers</h3>{offers.map(offer => <article className="card row" key={offer.id}>
              <div className="grow"><strong>Rs {Number(offer.counter_amount ?? offer.amount).toLocaleString()}</strong><p className="muted small">{offer.message || offer.seller_message || 'No message'} · {offer.status}</p></div>
              {offer.seller_id === userId && offer.status === 'pending' && <><button type="button" className="button button-small" onClick={() => void respondOffer(offer.id, 'accepted')}>Accept</button><button type="button" className="button button-outline button-small" onClick={() => { const value = window.prompt('Counteroffer amount in Rs'); if (value && Number(value) > 0) void respondOffer(offer.id, 'countered', Number(value)); }}>Counter</button><button type="button" className="text-button danger" onClick={() => void respondOffer(offer.id, 'rejected')}>Reject</button></>}
              {offer.buyer_id === userId && ['pending','countered'].includes(offer.status) && <button type="button" className="text-button danger" onClick={() => void respondOffer(offer.id, 'cancelled')}>Cancel</button>}
              {offer.buyer_id === userId && offer.status === 'countered' && <button type="button" className="button button-small" onClick={() => void respondOffer(offer.id, 'accepted')}>Accept counter</button>}
            </article>)}</div>}

            <WhatsAppForm key={selectedProduct.id} kind="product" phone={selectedProduct.whatsapp_phone} title={selectedProduct.name} onNotify={onNotify} />

            <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: '14px' }}>
              <h3>Customer Reviews ({reviews.length})</h3>
              <AppForm className="stack" onSubmit={e => void submitReview(e)}>
                <div className="row">
                  <label className="field-label" style={{ width: 150 }}>Rating
                    <FormSelect value={reviewRating} onChange={e => setReviewRating(Number(e.target.value))}>
                      {[5, 4, 3, 2, 1].map(r => <option key={r} value={r}>{'★'.repeat(r)} ({r})</option>)}
                    </FormSelect>
                  </label>
                  <FormInput className="grow" value={reviewText} onChange={e => setReviewText(e.target.value)} placeholder="Write your review…" maxLength={1000} />
                  <button className="button button-small">Submit</button>
                </div>
              </AppForm>
              {reviews.map(r => (
                <div className="comment" key={r.id}>
                  <div className="row"><strong>{r.reviewer_name}</strong><span className="stars">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span></div>
                  {r.review_text && <p style={{ margin: '4px 0 0' }}>{r.review_text}</p>}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {productFormOpen && userId && (
        <div className="sell-page card" aria-label="Sell your product">
          <AppForm className="sell-form stack" onSubmit={e => void saveProduct(e)}>
            <div className="sell-head"><button type="button" aria-label="Back" onClick={() => setProductFormOpen(false)}>←</button><h2>{editingProduct ? 'Edit product' : 'Sell your product'}</h2></div>
            <p className="sell-note">Fill in the details below. Your product goes live after admin approval.</p>
            <h3>Product details</h3>
            <div className="form-grid-2">
              <label className="field-label">Product name<FormInput name="name" required defaultValue={editingProduct?.name ?? ''} minLength={2} maxLength={140} /></label>
              <label className="field-label">Brand<FormInput name="brand" defaultValue={editingProduct?.brand ?? ''} /></label>
              <label className="field-label">Category<FormSelect name="category" defaultValue={editingProduct?.category ?? PRODUCT_CATEGORIES[0]}>{PRODUCT_CATEGORIES.map(c => <option key={c}>{c}</option>)}</FormSelect></label>
              <label className="field-label">Subcategory<FormInput name="subcategory" defaultValue={editingProduct?.subcategory ?? ''} /></label>
            </div>
            <h3>Price and stock</h3>
            <div className="form-grid-2">
              <label className="field-label">Price (Rs)<FormInput name="price" type="number" min="0" step="0.01" required defaultValue={editingProduct?.price ?? ''} /></label>
              <label className="field-label">Discount price (optional)<FormInput name="discount_price" type="number" min="0" step="0.01" defaultValue={editingProduct?.discount_price ?? ''} /></label>
              <label className="field-label">Stock quantity<FormInput name="stock_quantity" type="number" min="0" required defaultValue={editingProduct?.stock_quantity ?? 10} /></label>
              <label className="field-label">SKU<FormInput name="sku" defaultValue={editingProduct?.sku ?? ''} /></label>
              <label className="field-label">Condition<FormSelect name="condition" defaultValue={editingProduct?.condition ?? 'new'}><option value="new">New</option><option value="used">Used</option><option value="refurbished">Refurbished</option></FormSelect></label>
              <label className="field-label">Availability<FormSelect name="availability_status" defaultValue={editingProduct?.availability_status ?? 'in_stock'}><option value="in_stock">In stock</option><option value="out_of_stock">Out of stock</option><option value="pre_order">Pre-order</option><option value="discontinued">Discontinued</option></FormSelect></label>
              <label className="field-label">Country<FormSelect name="country" defaultValue={editingProduct?.country ?? userCountry}>{COUNTRIES.map(country => <option key={country.code} value={country.name}>{country.name}</option>)}</FormSelect></label>
            </div>
            <h3>Location and contact</h3>
            <label className="field-label">City or locality<FormInput name="city" required maxLength={80} defaultValue={editingProduct?.city ?? userCity} placeholder="City or locality" /></label>
            <label className="field-label">Location / area<FormInput name="location" defaultValue={editingProduct?.location ?? ''} /></label>
            <label className="field-label">Seller WhatsApp number<FormInput name="whatsapp_phone" type="tel" required minLength={10} maxLength={20} defaultValue={editingProduct?.whatsapp_phone ?? ''} placeholder="+92 300 1234567" /><small className="muted">Buyers can open a WhatsApp chat with this number.</small></label>
            <h3>Description and options</h3>
            <label className="field-label">Description<FormTextarea name="description" required rows={4} defaultValue={editingProduct?.description ?? ''} /></label>
            <div className="form-grid-2">
              <label className="field-label">Sizes (comma-separated)<FormInput name="sizes" defaultValue={editingProduct?.sizes.join(', ') ?? ''} placeholder="S, M, L, XL" /></label>
              <label className="field-label">Colors (comma-separated)<FormInput name="colors" defaultValue={editingProduct?.colors.join(', ') ?? ''} placeholder="Black, White, Cyan" /></label>
            </div>
            <label className="field-label">Variations (comma-separated label:value)<FormInput name="variations" defaultValue={editingProduct?.variations?.map(v => `${v.label}:${v.value}`).join(', ') ?? ''} placeholder="Storage:128GB, Storage:256GB" /></label>
            <label className="field-label">Return policy<FormInput name="return_policy" defaultValue={editingProduct?.return_policy ?? '7-day easy return'} /></label>
            <label className="field-label">Specifications (one Key: Value per line)<FormTextarea name="specifications" rows={3} defaultValue={Object.entries(editingProduct?.specifications ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n')} placeholder={'Warranty: 1 Year\nWeight: 500g'} /></label>
            <h3>Photos</h3>
            <label className="field-label">Upload product images (1 to 5)<FormInput type="file" name="product_images" accept="image/jpeg,image/png,image/webp,image/gif" multiple /></label>
            <label className="field-label">Or image URLs (one per line)<FormTextarea name="images_text" rows={2} defaultValue={editingProduct?.images.join('\n') ?? ''} /></label>
            <div className="row end">
              <button type="button" className="button button-outline" onClick={() => setProductFormOpen(false)}>Cancel</button>
              <button className="button" disabled={submitting}>{submitting ? 'Saving…' : editingProduct ? 'Save changes' : 'Publish product'}</button>
            </div>
          </AppForm>
        </div>
      )}
    </section>
  );
}