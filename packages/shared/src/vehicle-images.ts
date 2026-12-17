import type { Bike, VehicleImage } from './types.js';

export function getDefaultVehicleImage(_category: Bike['category'], _name = ''): string {
  return '/vehicle-placeholder.svg';
}

export function findVehicleImage(bike: Pick<Bike, 'brand' | 'name' | 'model'>, images: VehicleImage[]) {
  const searchText = `${bike.brand} ${bike.name} ${bike.model}`.toLowerCase();
  const image = images.find((entry) => searchText.includes(entry.modelKey));
  return image;
}
