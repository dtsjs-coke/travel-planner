/** 화면의 주소. 주소를 직접 적지 말 것. */
export const paths = {
  list: `/trips`,
  newTrip: (copyFrom?: number) => `/trips/new${copyFrom ? `?copy=${copyFrom}` : ''}`,
  trip: (tripId: number) => `/trips/${tripId}`,
}
